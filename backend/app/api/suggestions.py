from fastapi import APIRouter, Depends, HTTPException, status, Request, Query, BackgroundTasks
from sqlalchemy import func
from sqlalchemy.orm import Session
from typing import List, Optional
from pydantic import BaseModel
from datetime import datetime
from app.core.database import get_db, SessionLocal
from app.models.models import Suggestion, User
from app.api.auth import get_current_user

router = APIRouter(prefix="/api/suggestions", tags=["suggestions"])

class SuggestionCreate(BaseModel):
    activity_id: Optional[int] = None
    activity_type: Optional[str] = None
    custom_suggestion: Optional[str] = None
    comments: Optional[str] = None
    contact_name: Optional[str] = None
    contact: Optional[str] = None

class SuggestionResponse(BaseModel):
    id: int
    activity_id: Optional[int] = None
    activity_type: Optional[str] = None
    custom_suggestion: Optional[str] = None
    comments: Optional[str] = None
    status: str
    created_at: datetime

    class Config:
        from_attributes = True


def _client_ip(request: Request) -> str:
    ip_address = request.headers.get("x-forwarded-for")
    if ip_address:
        return ip_address.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _normalize_custom_text(text: Optional[str]) -> Optional[str]:
    if text is None:
        return None
    stripped = text.strip()
    return stripped or None


def _canonical_custom_suggestion(db: Session, activity_id: Optional[int], text: Optional[str]) -> Optional[str]:
    """Reuse an existing casing for the same text (case-insensitive) within an activity."""
    normalized = _normalize_custom_text(text)
    if not normalized or not activity_id:
        return normalized

    key = normalized.casefold()
    existing_rows = db.query(Suggestion.custom_suggestion).filter(
        Suggestion.activity_id == activity_id,
        Suggestion.activity_type == "custom",
        Suggestion.custom_suggestion != None,
        Suggestion.custom_suggestion != "",
    ).all()

    for (existing_text,) in existing_rows:
        if existing_text and existing_text.strip().casefold() == key:
            return existing_text.strip()

    return normalized


async def _notify_owner_suggestion(
    title: str,
    comments: Optional[str],
    activity_id: Optional[int],
    contact_name: Optional[str] = None,
    contact: Optional[str] = None,
) -> None:
    from app.services.email import email_service

    kind = "Nueva sugerencia / propuesta" if not activity_id else "Nueva propuesta en votación"
    contact_line = " — ".join(part for part in [(contact_name or "").strip(), (contact or "").strip()] if part) or "—"
    await email_service.send_owner_notification(
        subject=f"{kind}: {(title or '')[:80]}",
        kind_label=kind,
        fields={
            "Propuesta": (title or "").replace("\n", "<br>"),
            "Detalles": (comments or "—").replace("\n", "<br>"),
            "Contacto": contact_line.replace("\n", "<br>"),
            "Origen": f"Votación #{activity_id}" if activity_id else "Buzón general de la web",
        },
    )


class MineSuggestionUpdate(BaseModel):
    custom_suggestion: Optional[str] = None
    comments: Optional[str] = None
    contact_name: Optional[str] = None
    contact: Optional[str] = None


@router.post("", response_model=SuggestionResponse)
def create_suggestion(
    request: Request,
    suggestion: SuggestionCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    ip_address = _client_ip(request)

    # If no activity_id, this is a general proposal - set activity_type to 'custom'
    activity_type = suggestion.activity_type
    if not suggestion.activity_id:
        activity_type = 'custom'

    contact_name = _normalize_custom_text(suggestion.contact_name)
    contact = _normalize_custom_text(suggestion.contact)

    # Poll votes / custom proposals linked to an activity require a name; email/phone is optional
    if suggestion.activity_id and not contact_name:
        raise HTTPException(
            status_code=400,
            detail="Indica tu nombre para registrar tu participación",
        )

    custom_suggestion = suggestion.custom_suggestion
    if activity_type == "custom" or (custom_suggestion and not suggestion.activity_id):
        custom_suggestion = _canonical_custom_suggestion(
            db, suggestion.activity_id, custom_suggestion
        )

    # Restriction: Only one vote per IP for each specific activity (poll)
    # Note: No restriction for general proposals (activity_id == None)
    # Users can submit multiple different proposals
    if suggestion.activity_id:
        existing = db.query(Suggestion).filter(
            Suggestion.activity_id == suggestion.activity_id,
            Suggestion.ip_address == ip_address
        ).first()
        if existing:
            # Update existing vote instead of returning error
            existing.activity_type = activity_type
            existing.custom_suggestion = custom_suggestion
            existing.comments = suggestion.comments
            existing.contact_name = contact_name
            existing.contact = contact
            existing.created_at = func.now() if hasattr(func, 'now') else datetime.utcnow()
            db.commit()
            db.refresh(existing)
            return existing
    
    new_suggestion = Suggestion(
        activity_id=suggestion.activity_id,
        activity_type=activity_type,
        custom_suggestion=custom_suggestion,
        comments=suggestion.comments,
        contact_name=contact_name,
        contact=contact,
        ip_address=ip_address
    )

    db.add(new_suggestion)
    db.commit()
    db.refresh(new_suggestion)

    # Avisar a la propietaria cuando llega una propuesta con texto (no un voto silencioso)
    custom_text = (new_suggestion.custom_suggestion or "").strip()
    if custom_text and (not new_suggestion.activity_id or new_suggestion.activity_type == "custom"):
        background_tasks.add_task(
            _notify_owner_suggestion,
            custom_text,
            new_suggestion.comments,
            new_suggestion.activity_id,
            new_suggestion.contact_name,
            new_suggestion.contact,
        )

    return new_suggestion

@router.get("/mine/{activity_id}")
def get_my_suggestion(activity_id: int, request: Request, db: Session = Depends(get_db)):
    """Return the current visitor's vote/proposal for this activity (matched by IP)."""
    ip_address = _client_ip(request)
    existing = db.query(Suggestion).filter(
        Suggestion.activity_id == activity_id,
        Suggestion.ip_address == ip_address,
    ).first()
    if not existing:
        return None
    return {
        "id": existing.id,
        "activity_id": existing.activity_id,
        "activity_type": existing.activity_type,
        "custom_suggestion": existing.custom_suggestion,
        "comments": existing.comments,
        "contact_name": existing.contact_name,
        # Never expose contact/email publicly in this payload beyond what they typed;
        # return it so they can edit their own form.
        "contact": existing.contact,
    }


@router.put("/mine/{activity_id}", response_model=SuggestionResponse)
def update_my_suggestion(
    activity_id: int,
    payload: MineSuggestionUpdate,
    request: Request,
    db: Session = Depends(get_db),
):
    """Update only the current visitor's proposal (IP match)."""
    ip_address = _client_ip(request)
    existing = db.query(Suggestion).filter(
        Suggestion.activity_id == activity_id,
        Suggestion.ip_address == ip_address,
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail="No tienes ninguna propuesta en esta votación")

    contact_name = _normalize_custom_text(payload.contact_name)
    if contact_name is None and payload.contact_name is None:
        contact_name = existing.contact_name
    if not (contact_name or "").strip():
        raise HTTPException(status_code=400, detail="Indica tu nombre para actualizar tu participación")

    if payload.custom_suggestion is not None:
        custom_suggestion = _canonical_custom_suggestion(db, activity_id, payload.custom_suggestion)
        if not custom_suggestion:
            raise HTTPException(status_code=400, detail="La propuesta no puede estar vacía")
        existing.activity_type = "custom"
        existing.custom_suggestion = custom_suggestion

    if payload.comments is not None:
        existing.comments = payload.comments

    existing.contact_name = contact_name
    if payload.contact is not None:
        existing.contact = _normalize_custom_text(payload.contact)

    db.commit()
    db.refresh(existing)
    return existing


@router.delete("/mine/{activity_id}")
def delete_my_suggestion(
    activity_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    """Delete only the current visitor's proposal (IP match)."""
    ip_address = _client_ip(request)
    existing = db.query(Suggestion).filter(
        Suggestion.activity_id == activity_id,
        Suggestion.ip_address == ip_address,
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail="No tienes ninguna propuesta en esta votación")

    db.delete(existing)
    db.commit()
    return {"message": "Tu propuesta se ha eliminado"}


@router.get("/custom-proposals/{activity_id}")
def get_custom_proposals(activity_id: int, db: Session = Depends(get_db)):
    """
    Get unique custom proposals for an activity with vote counts.
    Groups case-insensitively after strip(); returns the most frequent casing.
    Includes proposer names only when the activity has show_proposer_names enabled.
    Never exposes email/phone publicly.
    """
    from app.models.models import Activity

    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    show_names = False
    if activity and isinstance(activity.activity_data, dict):
        show_names = bool(activity.activity_data.get("show_proposer_names"))

    rows = db.query(Suggestion).filter(
        Suggestion.activity_id == activity_id,
        Suggestion.activity_type == "custom",
        Suggestion.custom_suggestion != None,
        Suggestion.custom_suggestion != "",
    ).all()

    buckets: dict[str, dict] = {}
    for row in rows:
        raw_text = row.custom_suggestion
        if not raw_text:
            continue
        display = raw_text.strip()
        if not display:
            continue
        key = display.casefold()
        bucket = buckets.get(key)
        if not bucket:
            buckets[key] = {
                "text": display,
                "votes": 1,
                "variants": {display: 1},
                "names": [],
            }
        else:
            bucket["votes"] += 1
            bucket["variants"][display] = bucket["variants"].get(display, 0) + 1
            if bucket["variants"][display] > bucket["variants"].get(bucket["text"], 0):
                bucket["text"] = display

        if show_names:
            name = (row.contact_name or "").strip()
            if name and name not in bucket["names"]:
                bucket["names"].append(name)

    result = []
    for b in buckets.values():
        item = {"text": b["text"], "votes": b["votes"]}
        if show_names:
            item["names"] = b["names"]
        result.append(item)

    return sorted(
        result,
        key=lambda item: (-item["votes"], item["text"].casefold()),
    )

@router.get("/general-proposals")
def get_general_proposals(db: Session = Depends(get_db)):
    """
    Get all general proposals (without activity_id) individually with their comments
    """
    proposals = db.query(Suggestion).filter(
        Suggestion.activity_id == None,
        Suggestion.activity_type == 'custom',
        Suggestion.custom_suggestion != None,
        Suggestion.custom_suggestion != ''
    ).order_by(Suggestion.created_at.desc()).all()
    
    return [
        {
            "id": p.id,
            "text": p.custom_suggestion,
            "comments": p.comments,
            "contact_name": p.contact_name,
            "contact": p.contact,
            "status": p.status,
            "date": p.created_at.isoformat() if p.created_at else None
        }
        for p in proposals
    ]

@router.delete("/general-proposals")
def delete_general_proposal(id: int = Query(..., description="ID of the proposal to delete"), db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    Delete a general proposal by its ID
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
        
    deleted = db.query(Suggestion).filter(
        Suggestion.id == id
    ).delete(synchronize_session=False)
    
    if not deleted:
        raise HTTPException(status_code=404, detail="Proposal not found")
    
    db.commit()
    return {"message": "Propuesta eliminada correctamente"}


class CustomGroupUpdate(BaseModel):
    activity_id: int
    text: str
    new_text: str


@router.put("/custom-group")
def update_custom_proposal_group(
    payload: CustomGroupUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Rename all custom proposals that match the same text (case-insensitive) for an activity."""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")

    key = (payload.text or "").strip().casefold()
    new_text = (payload.new_text or "").strip()
    if not key or not new_text:
        raise HTTPException(status_code=400, detail="Texto de propuesta vacío")

    rows = db.query(Suggestion).filter(
        Suggestion.activity_id == payload.activity_id,
        Suggestion.activity_type == "custom",
        Suggestion.custom_suggestion != None,
        Suggestion.custom_suggestion != "",
    ).all()

    to_update = [
        row for row in rows
        if row.custom_suggestion and row.custom_suggestion.strip().casefold() == key
    ]
    if not to_update:
        raise HTTPException(status_code=404, detail="Proposal not found")

    canonical = _canonical_custom_suggestion(db, payload.activity_id, new_text) or new_text
    # Prefer the admin-provided casing when renaming the whole group.
    if canonical.casefold() == new_text.casefold():
        canonical = new_text

    for row in to_update:
        row.custom_suggestion = canonical
    db.commit()
    return {"message": "Propuesta actualizada correctamente", "updated": len(to_update), "text": canonical}


@router.delete("/custom-group")
def delete_custom_proposal_group(
    activity_id: int = Query(...),
    text: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete all custom proposals that match the same text (case-insensitive) for an activity."""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")

    key = text.strip().casefold()
    if not key:
        raise HTTPException(status_code=400, detail="Texto de propuesta vacío")

    rows = db.query(Suggestion).filter(
        Suggestion.activity_id == activity_id,
        Suggestion.activity_type == "custom",
        Suggestion.custom_suggestion != None,
        Suggestion.custom_suggestion != "",
    ).all()

    to_delete = [
        row for row in rows
        if row.custom_suggestion and row.custom_suggestion.strip().casefold() == key
    ]
    if not to_delete:
        raise HTTPException(status_code=404, detail="Proposal not found")

    for row in to_delete:
        db.delete(row)
    db.commit()
    return {"message": "Propuesta eliminada correctamente", "deleted": len(to_delete)}


@router.delete("/{suggestion_id}")
def delete_suggestion(
    suggestion_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a single suggestion / vote by id (admin)."""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")

    suggestion = db.query(Suggestion).filter(Suggestion.id == suggestion_id).first()
    if not suggestion:
        raise HTTPException(status_code=404, detail="Proposal not found")

    db.delete(suggestion)
    db.commit()
    return {"message": "Propuesta eliminada correctamente"}

class StatusUpdate(BaseModel):
    status: str

@router.put("/general-proposals/{id}/status")
def update_general_proposal_status(id: int, status_update: StatusUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    Update the status of a general proposal
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
        
    proposal = db.query(Suggestion).filter(Suggestion.id == id).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")
        
    proposal.status = status_update.status
    db.commit()
    return {"message": "Status updated successfully"}

@router.post("/general-proposals/{id}/share")
def share_general_proposal(
    id: int,
    background_tasks: BackgroundTasks,
    notify_subscribers: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Share a general proposal as a votable activity with predefined voting options.
    The proposal is deleted from the inbox and converted into a public poll.
    """
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
        
    proposal = db.query(Suggestion).filter(Suggestion.id == id).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")
        
    from app.models.models import Activity
    import re
    import unicodedata
    
    title = proposal.custom_suggestion or "Sugerencia"
    
    # Normalize unicode (accents, tildes, ñ, etc.) to ASCII for URL-safe slug
    normalized = unicodedata.normalize('NFKD', title.lower())
    ascii_title = normalized.encode('ascii', 'ignore').decode('ascii')
    slug = re.sub(r'[^\w\s-]', '', ascii_title)
    slug = re.sub(r'[-\s]+', '-', slug).strip('-')
    if not slug:
        from datetime import datetime
        slug = f"sugerencia-{int(datetime.utcnow().timestamp())}"

    # Ensure slug uniqueness
    base_slug = slug[:80]  # Limit slug length
    slug = base_slug
    counter = 1
    while db.query(Activity).filter(Activity.slug == slug).first():
        slug = f"{base_slug}-{counter}"
        counter += 1

    try:    
        new_activity = Activity(
            title=title,
            description=proposal.comments or "\u00bfTe gustar\u00eda que implement\u00e1ramos esta propuesta? \u00a1Vota y cu\u00e9ntanos tu opini\u00f3n!",
            type="sugerencia",
            is_active=True,
            slug=slug,
            translations=None,
            activity_data={
                "options": [
                    {"text": "Sí, me encanta la idea", "icon": "✅"},
                    {"text": "Me gustaría, pero con cambios", "icon": "🔄"},
                    {"text": "No estoy seguro/a", "icon": "🤔"},
                    {"text": "No me interesa", "icon": "❌"}
                ]
            }
        )
        db.add(new_activity)
        
        # Delete the proposal once shared as a poll
        db.delete(proposal)
        db.commit()
        db.refresh(new_activity)
        
        from app.api.activities import notify_subscribers_activity_change
        from app.core.translation_utils import auto_translate_background

        if new_activity.is_active and notify_subscribers:
            background_tasks.add_task(
                notify_subscribers_activity_change,
                new_activity.id,
                SessionLocal,
                "new"
            )
            
        # Trigger background auto translation
        background_tasks.add_task(
            auto_translate_background,
            SessionLocal,
            Activity,
            new_activity.id,
            {
                "title": title,
                "description": new_activity.description,
                "options": [
                    "Sí, me encanta la idea",
                    "Me gustaría, pero con cambios",
                    "No estoy seguro/a",
                    "No me interesa"
                ]
            }
        )
        
        return {"message": "Sugerencia compartida para votación exitosamente"}
    except Exception as e:
        db.rollback()
        import logging
        logging.getLogger(__name__).error(f"Error sharing proposal {id}: {e}")
        raise HTTPException(status_code=500, detail=f"Error al compartir la sugerencia: {str(e)}")

@router.get("", response_model=List[SuggestionResponse])
def get_suggestions(db: Session = Depends(get_db), limit: int = 100):
    return db.query(Suggestion).order_by(Suggestion.created_at.desc()).limit(limit).all()
