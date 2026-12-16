from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, BackgroundTasks
from sqlalchemy.orm import Session
from typing import List, Optional
from pydantic import BaseModel
from datetime import datetime
from app.core.database import get_db, SessionLocal
from app.models.models import Activity, User, Suggestion
from app.api.auth import get_current_user
from app.core.image_utils import save_upload_file, delete_file
from app.core.webhooks import notify_n8n_content_change
from app.core.translation_utils import auto_translate_background
from app.core.schedule_utils import check_global_overlap
from app.core.datetime_utils import parse_form_datetime
from app.core.price_utils import normalize_price_period
import json
from sqlalchemy import func
from app.models.models import Gallery, DashboardActivity, Subscription
from app.services.email import email_service
import os


router = APIRouter(prefix="/api/activities", tags=["activities"])

# Pydantic Schemas
class ActivityResponse(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    translations: Optional[dict] = None
    type: str # 'curso', 'taller', 'evento', 'retiro', 'sugerencia'
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    location: Optional[str] = None
    price: Optional[str] = None
    price_period: Optional[str] = None
    image_url: Optional[str] = None
    activity_data: Optional[dict] = None
    slug: Optional[str] = None
    is_active: bool = True
    is_finished_acknowledged: bool = False
    created_at: datetime
    updated_at: Optional[datetime] = None
    vote_results: Optional[dict] = None
    user_comments: Optional[List[dict]] = None


    class Config:
        from_attributes = True

# Helper for validation
def validate_course_schedule(db: Session, activity_data_str: str | None, type: str, exclude_id: int = None):
    """
    Validates that a course schedule doesn't overlap with existing classes or courses.
    Raises HTTPException(400) if overlap is detected.
    """
    if type != 'curso' or not activity_data_str:
        return

    try:
        data = json.loads(activity_data_str)
    except json.JSONDecodeError:
        # Invalid JSON, will fail later in the flow
        return
    
    if 'schedule' not in data or not isinstance(data['schedule'], list):
        return
    
    for session in data['schedule']:
        day = session.get('day')
        time = session.get('time')
        
        # Safely handle duration, default to 60 if missing or invalid
        try:
            duration = int(session.get('duration', 60))
        except (ValueError, TypeError):
            duration = 60
        
        if not day or not time:
            continue
        
        # Calculate end time
        try:
            h, m = map(int, time.split(':'))
        except (ValueError, AttributeError):
            # Invalid time format, skip this session
            continue
            
        total_min = h * 60 + m + duration
        end_h = (total_min // 60) % 24
        end_m = total_min % 60
        end_time = f"{end_h:02d}:{end_m:02d}"

        # Check for overlap - this will raise HTTPException if found
        overlap = check_global_overlap(
            db, day, time, end_time, 
            exclude_type='activity', 
            exclude_id=exclude_id
        )
        
        if overlap.exists:
            raise HTTPException(
                status_code=400, 
                detail=f"Conflicto de horario: Ya existe '{overlap.name}' el {day} de {overlap.start} a {overlap.end}."
            )

def _mark_subscribers_notified(db: Session, activity: Activity) -> None:
    data = dict(activity.activity_data or {})
    data["subscribers_notified_at"] = datetime.utcnow().isoformat() + "Z"
    activity.activity_data = data
    # Ensure JSONB change is detected
    from sqlalchemy.orm.attributes import flag_modified
    flag_modified(activity, "activity_data")
    db.commit()


async def notify_subscribers_activity_change(activity_id: int, db_session_factory, notification_type: str = "new", deleted_data: dict = None):
    """Background task to notify subscribers about activity changes (new, update, delete)"""
    db = db_session_factory()
    try:
        activity_data = None
        activity_id_for_url = activity_id
        activity = None

        if deleted_data:
            activity_data = deleted_data
        else:
            activity = db.query(Activity).filter(Activity.id == activity_id).first()
            if not activity:
                return
            activity_data = {
                "title": activity.title,
                "translations": activity.translations,
                "type": activity.type,
                "slug": activity.slug,
            }
        
        subscribers = db.query(Subscription).filter(
            Subscription.is_active == True,
            Subscription.is_confirmed == True
        ).all()
        recipients = [
            {
                "email": s.email, 
                "first_name": s.first_name, 
                "language": s.language or 'es'
            } for s in subscribers
        ]
        
        if not recipients:
            # Still mark as notified so the UI doesn't keep offering a useless send
            if activity is not None and notification_type != "delete":
                _mark_subscribers_notified(db, activity)
            return
        
        frontend_url = os.getenv("FRONTEND_URL", "https://www.yogayterapiasarunachala.es")
        slug = activity_data.get("slug") if activity_data else None
        kind = activity_data.get("type") if activity_data else None
        if slug and kind != "sugerencia" and "sugerencia" not in slug:
            activity_url = f"{frontend_url}/actividades/{slug}/"
        else:
            activity_url = f"{frontend_url}/actividades?activity={activity_id_for_url}"
        
        is_sugerencia = activity_data.get("type") == "sugerencia"
        if is_sugerencia:
            await email_service.send_suggestion_notification(recipients, activity_data, activity_url, notification_type)
        else:
            await email_service.send_activity_notification(recipients, activity_data, activity_url, notification_type)

        if activity is not None and notification_type != "delete":
            _mark_subscribers_notified(db, activity)
    except Exception as e:
        print(f"Error in notify_subscribers_activity_change: {e}")
    finally:
        db.close()

@router.get("", response_model=List[ActivityResponse])
def get_activities(db: Session = Depends(get_db), active_only: bool = True):
    query = db.query(Activity)
    if active_only:
        now = datetime.utcnow()
        # Proactive cleanup: Delete courses that have end_date in the past
        # Note: We only delete if they are expired and should not be showing
        expired_courses = db.query(Activity).filter(
            Activity.type == 'curso',
            Activity.end_date != None,
            Activity.end_date < now
        ).all()
        
        for expired in expired_courses:
            if expired.image_url:
                delete_file(expired.image_url)
            db.delete(expired)
        
        if expired_courses:
            db.commit()

        query = query.filter(Activity.is_active == True)
        # Filter out activities that have an end_date that has passed (fallback)
        query = query.filter((Activity.end_date == None) | (Activity.end_date >= now))
    
    activities = query.order_by(Activity.start_date.asc().nulls_last(), Activity.created_at.desc()).all()
    
    # Enrich suggestion activities with vote data and comments (Optimized: 1 query instead of N+1)
    sugerencia_ids = [a.id for a in activities if a.type == 'sugerencia']
    if sugerencia_ids:
        # Fetch all suggestions for these activities in one go
        all_suggestions = db.query(Suggestion).filter(Suggestion.activity_id.in_(sugerencia_ids)).order_by(Suggestion.created_at.desc()).all()
        
        # Group suggestions by activity_id
        suggestions_by_activity = {}
        for s in all_suggestions:
            if s.activity_id not in suggestions_by_activity:
                suggestions_by_activity[s.activity_id] = []
            suggestions_by_activity[s.activity_id].append(s)
            
        for activity in activities:
            if activity.type == 'sugerencia':
                activity_suggestions = suggestions_by_activity.get(activity.id, [])
                
                vote_results = {}
                custom_proposals = {}
                regular_comments = []
                
                for s in activity_suggestions:
                    # 1. Process standard votes (with support for multiple selections)
                    if s.activity_type and s.activity_type != 'custom':
                        options = [opt.strip() for opt in s.activity_type.split(',') if opt.strip()]
                        for opt in options:
                            vote_results[opt] = vote_results.get(opt, 0) + 1
                    
                    # 2. Process custom proposals (case-insensitive)
                    if s.activity_type == 'custom' and s.custom_suggestion:
                        proposal_text = s.custom_suggestion.strip()
                        if proposal_text:
                            key = proposal_text.casefold()
                            if key not in custom_proposals:
                                custom_proposals[key] = {
                                    'text': proposal_text,
                                    'votes': 0,
                                    'date': s.created_at,
                                    'supporters': [],
                                    'suggestion_ids': [],
                                }
                            custom_proposals[key]['votes'] += 1
                            custom_proposals[key]['suggestion_ids'].append(s.id)
                            if s.created_at and (not custom_proposals[key]['date'] or s.created_at > custom_proposals[key]['date']):
                                custom_proposals[key]['date'] = s.created_at
                            name = (getattr(s, 'contact_name', None) or '').strip()
                            contact = (getattr(s, 'contact', None) or '').strip()
                            if name or contact:
                                custom_proposals[key]['supporters'].append({
                                    'name': name or None,
                                    'contact': contact or None,
                                    'id': s.id,
                                })
                    
                    # 3. Process regular comments / option votes with identity
                    else:
                        text = s.comments or s.custom_suggestion or ""
                        name = (getattr(s, 'contact_name', None) or '').strip()
                        contact = (getattr(s, 'contact', None) or '').strip()
                        if text or name or contact or s.activity_type:
                            regular_comments.append({
                                "id": s.id,
                                "text": text or (s.activity_type or ""),
                                "option": s.activity_type,
                                "date": s.created_at.isoformat() if s.created_at else None,
                                "contact_name": name or None,
                                "contact": contact or None,
                            })
                
                activity.vote_results = vote_results
                activity.user_comments = []

                # Ensure visibility flag always exists in JSON (not a DB column)
                if isinstance(activity.activity_data, dict):
                    data = dict(activity.activity_data)
                    if "show_proposer_names" not in data:
                        data["show_proposer_names"] = False
                        activity.activity_data = data
                
                # Add grouped custom proposals to user_comments
                p_items = sorted(custom_proposals.values(), key=lambda x: x['votes'], reverse=True)
                for p_data in p_items:
                    activity.user_comments.append({
                        "text": p_data['text'],
                        "option": "custom",
                        "votes": p_data['votes'],
                        "date": p_data['date'].isoformat() if p_data['date'] else None,
                        "supporters": p_data['supporters'],
                        "suggestion_ids": p_data['suggestion_ids'],
                    })
                
                # Add regular comments
                activity.user_comments.extend(regular_comments)

                # Public listing: never expose email/phone; names only if enabled
                # Proposals themselves are always returned; only names are optional.
                if active_only:
                    show_names = isinstance(activity.activity_data, dict) and bool(
                        activity.activity_data.get("show_proposer_names")
                    )
                    sanitized = []
                    for comment in activity.user_comments:
                        entry = {
                            "text": comment.get("text"),
                            "option": comment.get("option"),
                            "votes": comment.get("votes"),
                            "date": comment.get("date"),
                        }
                        if show_names:
                            if comment.get("option") == "custom":
                                names = [
                                    s.get("name")
                                    for s in (comment.get("supporters") or [])
                                    if s.get("name")
                                ]
                                if names:
                                    entry["names"] = names
                            elif comment.get("contact_name"):
                                entry["names"] = [comment["contact_name"]]
                        sanitized.append(entry)
                    activity.user_comments = sanitized
    
    return activities

@router.get("/featured", response_model=List[ActivityResponse])
def get_featured_activities(db: Session = Depends(get_db)):
    """
    Get activities marked as featured (has_reminder=true in activity_data).
    Only returns active activities of type taller, evento, or retiro.
    """
    now = datetime.utcnow()
    
    # Get all active activities (excluding sugerencias and cursos)
    activities = db.query(Activity).filter(
        Activity.is_active == True,
        Activity.type.in_(['taller', 'evento', 'retiro']),
        (Activity.end_date == None) | (Activity.end_date >= now)
    ).order_by(Activity.start_date.asc().nulls_last()).all()
    
    # Filter activities that have has_reminder=true in activity_data
    featured = []
    for activity in activities:
        if activity.activity_data and isinstance(activity.activity_data, dict):
            if activity.activity_data.get('has_reminder') is True:
                featured.append(activity)
    
    return featured


@router.get("/{activity_id}", response_model=ActivityResponse)
def get_activity(activity_id: int, db: Session = Depends(get_db)):
    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    if activity.type == 'sugerencia':
        # Calculate vote results with support for multiple selections
        suggestions_for_votes = db.query(Suggestion.activity_type)\
                  .filter(Suggestion.activity_id == activity.id).all()
        
        vote_results = {}
        for row in suggestions_for_votes:
            if row[0]:
                # Multiple selections are stored as comma-separated values
                options = [opt.strip() for opt in row[0].split(',') if opt.strip()]
                for opt in options:
                    vote_results[opt] = vote_results.get(opt, 0) + 1
        
        activity.vote_results = vote_results
        
        # Fetch all suggestions for this activity
        suggestions = db.query(Suggestion)\
                     .filter(Suggestion.activity_id == activity.id)\
                     .order_by(Suggestion.created_at.desc()).all()
        
        activity.user_comments = []
        
        # Group custom suggestions by text with vote counts
        custom_proposals = {}
        regular_comments = []
        
        for s in suggestions:
            if s.activity_type == 'custom' and s.custom_suggestion:
                proposal_text = s.custom_suggestion.strip()
                if proposal_text:
                    key = proposal_text.casefold()
                    if key not in custom_proposals:
                        custom_proposals[key] = {
                            'text': proposal_text,
                            'votes': 0,
                            'date': s.created_at,
                            'supporters': [],
                            'suggestion_ids': [],
                        }
                    custom_proposals[key]['votes'] += 1
                    custom_proposals[key]['suggestion_ids'].append(s.id)
                    if s.created_at and (
                        not custom_proposals[key]['date'] or s.created_at > custom_proposals[key]['date']
                    ):
                        custom_proposals[key]['date'] = s.created_at
                    name = (getattr(s, 'contact_name', None) or '').strip()
                    contact = (getattr(s, 'contact', None) or '').strip()
                    if name or contact:
                        custom_proposals[key]['supporters'].append({
                            'name': name or None,
                            'contact': contact or None,
                            'id': s.id,
                        })
            else:
                # Regular comments / option votes with identity
                text = s.comments or ""
                name = (getattr(s, 'contact_name', None) or '').strip()
                contact = (getattr(s, 'contact', None) or '').strip()
                if text or name or contact or s.activity_type:
                    regular_comments.append({
                        "id": s.id,
                        "text": text or (s.activity_type or ""),
                        "option": s.activity_type,
                        "date": s.created_at,
                        "contact_name": name or None,
                        "contact": contact or None,
                    })
        
        # Add grouped custom proposals to user_comments
        for proposal_data in sorted(custom_proposals.values(), key=lambda x: x['votes'], reverse=True):
            activity.user_comments.append({
                "text": proposal_data['text'],
                "option": "custom",
                "votes": proposal_data['votes'],
                "date": proposal_data['date'],
                "supporters": proposal_data['supporters'],
                "suggestion_ids": proposal_data['suggestion_ids'],
            })
        
        # Add regular comments
        activity.user_comments.extend(regular_comments)
        
    return activity

@router.post("", response_model=ActivityResponse)
async def create_activity(
    background_tasks: BackgroundTasks,
    title: str = Form(...),
    description: str = Form(None),
    translations: str = Form(None),
    activity_data: str = Form(None),
    type: str = Form(...),
    start_date: str = Form(None),
    end_date: str = Form(None),
    location: str = Form(None),
    price: str = Form(None),
    price_period: str = Form(None),
    slug: str = Form(None),
    image: UploadFile = File(None),
    is_active: bool = Form(True),
    notify_subscribers: bool = Form(False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
    
    # Validate overlap for courses
    validate_course_schedule(db, activity_data, type)

    image_url = None
    if image:
        subdir = "gallery/suggestions" if type == 'sugerencia' else "gallery/activities"
        image_url = save_upload_file(image, subdirectory=subdir, title=title)

    # Handle dates (datetime-local → Madrid; ISO con TZ se respeta)
    try:
        start_dt = parse_form_datetime(start_date)
        end_dt = parse_form_datetime(end_date)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Fecha inválida: {exc}") from exc
    
    # Generate slug if not provided - use title as base
    final_slug = slug
    if not final_slug or (isinstance(final_slug, str) and not final_slug.strip()):
        import re
        final_slug = re.sub(r'[^\w\s-]', '', title.lower())
        final_slug = re.sub(r'[-\s]+', '-', final_slug).strip('-')
        # Fallback if still empty
        if not final_slug:
            final_slug = f"activity-{int(datetime.utcnow().timestamp())}"

    new_activity = Activity(
        title=title,
        description=description or "",
        translations=json.loads(translations) if translations else None,
        activity_data=json.loads(activity_data) if activity_data else None,
        type=type,
        start_date=start_dt,
        end_date=end_dt,
        location=location or "",
        price=price or "",
        price_period=normalize_price_period(price_period),
        image_url=image_url,
        slug=final_slug,
        is_active=is_active,
        needs_reindex=True  # Mark for RAG sync on creation
    )
    db.add(new_activity)
    db.commit()
    db.refresh(new_activity)
    
    # Register in Gallery if image exists
    if image_url:
        gallery_item = Gallery(
            url=image_url,
            alt_text=f"Imagen para {title}",
            category="sugerencias" if type == 'sugerencia' else "actividades"
        )
        db.add(gallery_item)
        db.commit()
    
    # Log to dashboard activity
    type_labels = {
        'sugerencia': 'sugerencia',
        'curso': 'curso',
        'taller': 'taller',
        'evento': 'evento',
        'retiro': 'retiro'
    }
    label = type_labels.get(type, 'actividad')
    prefix = "Nueva" if type in ['sugerencia', 'actividad'] else "Nuevo"
    
    activity_log = DashboardActivity(
        type='activity',
        action='created',
        title=f"{prefix} {label}: {title}",
        entity_id=new_activity.id
    )
    db.add(activity_log)
    db.commit()
    
    # Notify RAG system (n8n) with complete entity - using background task to avoid blocking
    background_tasks.add_task(notify_n8n_content_change, new_activity.id, "activity", "create", db=None, entity=new_activity)
    
    # Auto-translate if no translations provided or translations are empty
    is_translations_empty = not translations or translations == "{}" or translations == "null"
    if is_translations_empty and background_tasks:
        # Use RAW activity_data from form to avoid DB state issues
        translation_fields = {"title": title}
        if description:
            translation_fields["description"] = description
        
        try:
            # Parse the raw JSON string received from React
            raw_ad = json.loads(activity_data) if activity_data else {}
            if isinstance(raw_ad, dict) and "options" in raw_ad:
                opts = raw_ad["options"]
                if isinstance(opts, list):
                    # Extract text from options regardless of their structure
                    translation_fields["options"] = [
                        o.get('text', '') if isinstance(o, dict) else str(o) 
                        for o in opts if o
                    ]
                
                if "custom_field_label" in raw_ad and raw_ad["custom_field_label"]:
                    translation_fields["custom_field_label"] = raw_ad["custom_field_label"]
        except Exception as e:
            print(f"Error parsing raw activity_data for translation: {e}")

        # Final sanity check to avoid sending empty lists to AI
        translation_fields = {k: v for k, v in translation_fields.items() if v}
        if "options" in translation_fields and not translation_fields["options"]:
            del translation_fields["options"]
        
        if translation_fields:
            background_tasks.add_task(
                auto_translate_background, 
                SessionLocal, 
                Activity, 
                new_activity.id, 
                translation_fields
            )
    
    if new_activity.is_active and notify_subscribers:
        background_tasks.add_task(
            notify_subscribers_activity_change,
            new_activity.id,
            SessionLocal,
            "new"
        )
    
    return new_activity


@router.put("/{activity_id}", response_model=ActivityResponse)
async def update_activity(
    activity_id: int,
    background_tasks: BackgroundTasks,
    title: str = Form(None),
    description: str = Form(None),
    translations: str = Form(None),
    activity_data: str = Form(None),
    type: str = Form(None),
    start_date: str = Form(None),
    end_date: str = Form(None),
    location: str = Form(None),
    price: str = Form(None),
    price_period: str = Form(None),
    slug: str = Form(None),
    is_active: bool = Form(None),
    is_finished_acknowledged: bool = Form(None),
    notify_subscribers: bool = Form(False),
    image: UploadFile = File(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
    
    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    # Validate overlap if modifying course data or type
    check_type = type if type else activity.type
    check_data = activity_data if activity_data else (json.dumps(activity.activity_data) if activity.activity_data else None)
    
    validate_course_schedule(db, check_data, check_type, exclude_id=activity_id)
    
    if image:
        if activity.image_url:
            delete_file(activity.image_url)
        
        subdir = "gallery/suggestions" if (type or activity.type) == 'sugerencia' else "gallery/activities"
        activity.image_url = save_upload_file(image, subdirectory=subdir, title=title or activity.title)

    # Capture original fields
    original_title = activity.title
    original_description = activity.description
    original_data = activity.activity_data or {}
    original_options = []
    original_custom_field_label = ""
    if activity.activity_data and isinstance(activity.activity_data, dict):
        if "options" in activity.activity_data:
            original_options = [o.get('text', '') if isinstance(o, dict) else str(o) for o in (original_data.get("options") or []) if o]
    original_custom_field_label = original_data.get("custom_field_label", "")
    original_translations = dict(activity.translations or {})

    if title is not None: activity.title = title
    if description is not None: activity.description = description
    
    # Protect translations: only overwrite if provided and not effectively empty
    if translations is not None:
        try:
            parsed_trans = json.loads(translations)
            # If incoming is empty but we have existing, protect them
            if (not parsed_trans or len(parsed_trans) == 0) and activity.translations and len(activity.translations) > 0:
                print(f"🛡️ Protecting existing translations for Activity #{activity_id}")
            else:
                activity.translations = parsed_trans
        except:
            pass

    if activity_data is not None: activity.activity_data = json.loads(activity_data) if activity_data else None
    if type is not None: activity.type = type
    if start_date is not None:
        try:
            activity.start_date = parse_form_datetime(start_date)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Fecha de inicio inválida: {exc}") from exc
    if end_date is not None:
        try:
            activity.end_date = parse_form_datetime(end_date)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=f"Fecha de fin inválida: {exc}") from exc
    if location is not None: activity.location = location
    if price is not None: activity.price = price
    if price_period is not None: activity.price_period = normalize_price_period(price_period)
    if slug is not None: activity.slug = slug
    if is_active is not None: activity.is_active = is_active
    if is_finished_acknowledged is not None: activity.is_finished_acknowledged = is_finished_acknowledged
    
    db.commit()
    db.refresh(activity)

    # Register in Gallery if a NEW image was uploaded
    if image and activity.image_url:
        gallery_item = Gallery(
            url=activity.image_url,
            alt_text=f"Imagen para {activity.title}",
            category="sugerencias" if activity.type == 'sugerencia' else "actividades"
        )
        db.add(gallery_item)
        db.commit()
    
    # Notify RAG system (n8n) with complete entity - using background task to avoid blocking
    background_tasks.add_task(notify_n8n_content_change, activity.id, "activity", "update", db=None, entity=activity)
    
    # Re-translate if main fields changed and no new translations provided
    needs_translation = False
    if (activity.title or "").strip() != (original_title or "").strip(): needs_translation = True
    if (activity.description or "").strip() != (original_description or "").strip(): needs_translation = True
    
    new_options = []
    if activity.activity_data and isinstance(activity.activity_data, dict) and "options" in activity.activity_data:
        new_options = [o.get('text', '') if isinstance(o, dict) else str(o) for o in activity.activity_data["options"] if o]
    
    # Normalize options for comparison
    def normalize_list(lst): return sorted([str(x).strip() for x in lst if x])
    if normalize_list(new_options) != normalize_list(original_options):
        needs_translation = True
        
    new_custom_field_label = ""
    if activity.activity_data and isinstance(activity.activity_data, dict):
        new_custom_field_label = activity.activity_data.get("custom_field_label", "")
    if (new_custom_field_label or "").strip() != (original_custom_field_label or "").strip():
        needs_translation = True

    # Re-translate if main fields changed OR translations are missing
    is_translations_missing = not activity.translations or len(activity.translations) == 0
    
    # Check if user manually changed translations in this request
    manual_trans_change = False
    if translations is not None:
        try:
            # Parse if string
            provided_trans = json.loads(translations) if isinstance(translations, str) else translations
            if provided_trans != original_translations:
                manual_trans_change = True
        except:
            manual_trans_change = True

    if needs_translation or (is_translations_missing and not manual_trans_change):
        # Use RAW activity_data from form to ensure we have the newest edits
        translation_fields = {"title": activity.title}
        if activity.description:
            translation_fields["description"] = activity.description
            
        if new_options:
            translation_fields["options"] = new_options
        
        if activity.activity_data and isinstance(activity.activity_data, dict) and activity.activity_data.get("custom_field_label"):
            translation_fields["custom_field_label"] = activity.activity_data["custom_field_label"]

        # Keep empty strings to ensure stale translations are cleared
        translation_fields = {k: v for k, v in translation_fields.items() if v is not None}
        
        if translation_fields:
            print(f"🔄 QUEUEING TRANSLATION for Activity #{activity.id} (fields: {list(translation_fields.keys())})")
            background_tasks.add_task(
                auto_translate_background, 
                SessionLocal, 
                Activity, 
                activity.id, 
                translation_fields
            )

    # Notify subscribers only when explicitly requested and not already sent
    already_notified = isinstance(activity.activity_data, dict) and activity.activity_data.get("subscribers_notified_at")
    if activity.is_active and notify_subscribers and not already_notified:
        background_tasks.add_task(
            notify_subscribers_activity_change,
            activity.id,
            SessionLocal,
            "update"
        )

    return activity


class ProposerNamesUpdate(BaseModel):
    enabled: bool


@router.patch("/{activity_id}/proposer-names", response_model=ActivityResponse)
def update_proposer_names_visibility(
    activity_id: int,
    payload: ProposerNamesUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Toggle public visibility of proposer names without replacing the rest of activity_data."""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")

    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    if activity.type != "sugerencia":
        raise HTTPException(status_code=400, detail="Solo aplica a votaciones/sugerencias")

    from sqlalchemy.orm.attributes import flag_modified

    data = dict(activity.activity_data or {})
    data["show_proposer_names"] = bool(payload.enabled)
    activity.activity_data = data
    flag_modified(activity, "activity_data")
    db.commit()
    db.refresh(activity)
    return activity


@router.post("/{activity_id}/notify-subscribers")
async def notify_activity_subscribers(
    activity_id: int,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Send subscriber emails for an activity that has not been notified yet."""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")

    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    if not activity.is_active:
        raise HTTPException(status_code=400, detail="La actividad no está activa")

    data = activity.activity_data if isinstance(activity.activity_data, dict) else {}
    if data.get("subscribers_notified_at"):
        raise HTTPException(status_code=400, detail="Los emails ya se enviaron para esta publicación")

    background_tasks.add_task(
        notify_subscribers_activity_change,
        activity.id,
        SessionLocal,
        "new",
    )
    return {"message": "Notificación encolada", "activity_id": activity.id}


@router.post("/{activity_id}/acknowledge-finish")
async def acknowledge_activity_finish(
    activity_id: int,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
    
    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    if activity.image_url:
        delete_file(activity.image_url)
    
    # Notify RAG system (n8n) - using background task to avoid blocking
    background_tasks.add_task(notify_n8n_content_change, activity_id, "activity", "delete", db=None, entity=activity)
    
    # Notify subscribers BEFORE deleting
    if activity.is_active and activity.type != 'sugerencia':
        background_tasks.add_task(
            notify_subscribers_activity_change,
            activity.id,
            SessionLocal,
            "delete",
            {"title": activity.title, "translations": activity.translations, "type": activity.type, "slug": activity.slug}
        )
    
    db.delete(activity)
    db.commit()
    
    return {"message": "Activity deleted after acknowledgement"}

@router.delete("/{activity_id}")
async def delete_activity(
    activity_id: int,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")
    
    activity = db.query(Activity).filter(Activity.id == activity_id).first()
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    if activity.image_url:
        delete_file(activity.image_url)

    # Notify RAG system (n8n) - using background task to avoid blocking
    background_tasks.add_task(notify_n8n_content_change, activity_id, "activity", "delete", db=None, entity=activity)
    
    # Log to dashboard activity
    activity_log = DashboardActivity(
        type='activity',
        action='deleted',
        title=activity.title,
        entity_id=activity_id
    )
    db.add(activity_log)

    # Notify subscribers BEFORE deleting
    if activity.is_active and activity.type != 'sugerencia':
        background_tasks.add_task(
            notify_subscribers_activity_change,
            activity.id,
            SessionLocal,
            "delete",
            {"title": activity.title, "translations": activity.translations, "type": activity.type, "slug": activity.slug}
        )
    
    db.delete(activity)
    db.commit()
    
    return {"message": "Activity deleted successfully"}
