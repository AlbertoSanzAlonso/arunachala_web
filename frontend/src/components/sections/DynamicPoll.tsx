import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from 'config';
import { getTranslated } from 'utils/translate';
import { getImageUrl } from 'utils/imageUtils';
import ShareButton from 'components/ui/ShareButton';
import ConfirmModal from 'components/ui/modals/ConfirmModal';

interface Activity {
    id: number;
    title: string;
    description: string | null;
    image_url: string | null;
    start_date?: string | null;
    translations?: any;
    activity_data?: any;
    user_comments?: {
        text?: string;
        option?: string;
        votes?: number;
        names?: string[];
    }[];
}

interface UserSuggestion {
    id: number;
    activity_id: number | null;
    activity_type: string | null;
    custom_suggestion?: string | null;
}

interface CustomProposal {
    text: string;
    votes: number;
    names?: string[];
}

interface DynamicPollProps {
    activity: Activity;
    userSuggestions: UserSuggestion[];
    onVote: () => void;
    showShare?: boolean;
    showImage?: boolean;
}

const voteStorageKey = (activityId: number) => `suggestion-vote-${activityId}`;
const contactStorageKey = (activityId: number) => `suggestion-contact-${activityId}`;

const readStoredContact = (activityId: number) => {
    try {
        const raw = sessionStorage.getItem(contactStorageKey(activityId));
        if (!raw) return { name: '', contact: '' };
        const parsed = JSON.parse(raw);
        return {
            name: typeof parsed?.name === 'string' ? parsed.name : '',
            contact: typeof parsed?.contact === 'string' ? parsed.contact : '',
        };
    } catch {
        return { name: '', contact: '' };
    }
};

const DynamicPoll: React.FC<DynamicPollProps> = ({ activity, userSuggestions, onVote, showShare = true, showImage = true }) => {
    const { t, i18n } = useTranslation();
    const storedContact = readStoredContact(activity.id);
    const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
    const [comments, setComments] = useState('');
    const [customText, setCustomText] = useState('');
    const [contactName, setContactName] = useState(storedContact.name);
    const [contact, setContact] = useState(storedContact.contact);
    const seedProposals = (): CustomProposal[] => {
        const comments = activity.user_comments || [];
        return comments
            .filter((c) => c.option === 'custom' && (c.text || '').trim())
            .map((c) => ({
                text: (c.text || '').trim(),
                votes: c.votes || 1,
                names: Array.isArray(c.names) ? c.names : undefined,
            }));
    };
    const [customProposals, setCustomProposals] = useState<CustomProposal[]>(seedProposals);
    const [loadingProposals, setLoadingProposals] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [alreadyVoted, setAlreadyVoted] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [myProposal, setMyProposal] = useState<string | null>(() => {
        try {
            return sessionStorage.getItem(voteStorageKey(activity.id));
        } catch {
            return null;
        }
    });
    const [isEditing, setIsEditing] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [pendingAction, setPendingAction] = useState<
        null | { kind: 'propose' | 'plus_one' | 'edit' | 'vote'; text?: string }
    >(null);
    const [successKind, setSuccessKind] = useState<'proposal' | 'vote' | 'edit' | null>(null);

    const isMultiple = activity.activity_data?.allow_multiple || false;
    const allowCustom = Boolean(activity.activity_data?.allow_custom);
    const pollOptions = activity.activity_data?.options || [];
    const isOpenBoard = allowCustom || pollOptions.length === 0;
    const hasFixedOptions = pollOptions.length > 0;
    const showProposerNames = Boolean(activity.activity_data?.show_proposer_names);
    const hasName = Boolean(contactName.trim());

    const options = pollOptions.map((o: any, index: number) => {
        const lang = (i18n.language || 'es').split('-')[0].toLowerCase();
        let translations = activity.translations;
        if (typeof translations === 'string') {
            try { translations = JSON.parse(translations); } catch (e) { translations = null; }
        }
        const langTranslations = translations?.[lang];
        let translatedTitle = o.text;
        if (langTranslations && Array.isArray(langTranslations.options) && langTranslations.options[index]) {
            translatedTitle = langTranslations.options[index];
        }
        return { id: o.text, title: translatedTitle, icon: o.icon || '✨' };
    });

    const proposalLabel =
        getTranslated(activity, 'custom_field_label', i18n.language) ||
        activity.activity_data?.custom_field_label ||
        t('activities.suggestions.custom_label');

    const eventWhenLabel = (() => {
        if (!activity.start_date) return null;
        const when = new Date(activity.start_date);
        if (Number.isNaN(when.getTime())) return null;
        const dayLabel = when.toLocaleDateString(i18n.language, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
        });
        const timeLabel = when.toLocaleTimeString(i18n.language, {
            hour: '2-digit',
            minute: '2-digit',
        });
        return { dayLabel, timeLabel };
    })();

    const rememberMyProposal = useCallback((text: string | null) => {
        setMyProposal(text);
        try {
            if (text) sessionStorage.setItem(voteStorageKey(activity.id), text);
            else sessionStorage.removeItem(voteStorageKey(activity.id));
        } catch {
            /* ignore */
        }
    }, [activity.id]);

    const rememberContact = useCallback((name: string, value: string) => {
        try {
            sessionStorage.setItem(
                contactStorageKey(activity.id),
                JSON.stringify({ name, contact: value })
            );
        } catch {
            /* ignore */
        }
    }, [activity.id]);

    const requireName = () => {
        if (hasName) return true;
        setSubmitError(t('activities.suggestions.contact_required'));
        return false;
    };

    const fetchCustomProposals = useCallback(async () => {
        if (!isOpenBoard) return;
        setLoadingProposals(true);
        try {
            const res = await fetch(`${API_BASE_URL}/api/suggestions/custom-proposals/${activity.id}`);
            if (res.ok) {
                const data = await res.json();
                setCustomProposals(Array.isArray(data) ? data : []);
            }
        } catch (error) {
            console.error('Error loading custom proposals:', error);
        } finally {
            setLoadingProposals(false);
        }
    }, [activity.id, isOpenBoard]);

    const fetchMySuggestion = useCallback(async () => {
        if (!isOpenBoard) return;
        try {
            const res = await fetch(`${API_BASE_URL}/api/suggestions/mine/${activity.id}`);
            if (!res.ok) return;
            const data = await res.json();
            if (data && data.custom_suggestion) {
                rememberMyProposal(data.custom_suggestion);
                if (data.contact_name) setContactName(data.contact_name);
                if (data.contact) setContact(data.contact);
                rememberContact(data.contact_name || '', data.contact || '');
            } else if (data === null) {
                rememberMyProposal(null);
            }
        } catch (error) {
            console.error('Error loading my suggestion:', error);
        }
    }, [activity.id, isOpenBoard, rememberMyProposal, rememberContact]);

    useEffect(() => {
        fetchCustomProposals();
        fetchMySuggestion();
    }, [fetchCustomProposals, fetchMySuggestion]);

    const startEdit = (text: string) => {
        setCustomText(text);
        setIsEditing(true);
        setSubmitError(null);
    };

    const cancelEdit = () => {
        setCustomText('');
        setIsEditing(false);
        setSubmitError(null);
    };

    const requestDeleteMyProposal = () => setShowDeleteConfirm(true);

    const deleteMyProposal = async () => {
        setShowDeleteConfirm(false);
        setIsSubmitting(true);
        setSubmitError(null);
        try {
            const res = await fetch(`${API_BASE_URL}/api/suggestions/mine/${activity.id}`, {
                method: 'DELETE',
            });
            if (res.ok) {
                rememberMyProposal(null);
                cancelEdit();
                await fetchCustomProposals();
                onVote();
            } else {
                const data = await res.json().catch(() => ({}));
                setSubmitError(data.detail || t('activities.suggestions.delete_own_error'));
            }
        } catch (error) {
            console.error('Error deleting my proposal:', error);
            setSubmitError(t('activities.suggestions.delete_own_error'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const submitCustomProposal = async (
        text: string,
        actionKind: 'propose' | 'plus_one' | 'edit' = 'propose'
    ) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        if (!requireName()) return;

        const name = contactName.trim();
        const contactValue = contact.trim();
        const editing = actionKind === 'edit';

        setIsSubmitting(true);
        setSubmitError(null);
        setPendingAction(null);
        try {
            const response = await fetch(
                editing
                    ? `${API_BASE_URL}/api/suggestions/mine/${activity.id}`
                    : `${API_BASE_URL}/api/suggestions`,
                {
                    method: editing ? 'PUT' : 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(
                        editing
                            ? {
                                  custom_suggestion: trimmed,
                                  contact_name: name,
                                  contact: contactValue || null,
                              }
                            : {
                                  activity_id: activity.id,
                                  activity_type: 'custom',
                                  custom_suggestion: trimmed,
                                  contact_name: name,
                                  contact: contactValue || null,
                              }
                    ),
                }
            );

            if (response.ok) {
                rememberMyProposal(trimmed);
                rememberContact(name, contactValue);
                setCustomText('');
                setIsEditing(false);
                await fetchCustomProposals();
                onVote();
                setSuccessKind(
                    actionKind === 'edit' ? 'edit' : actionKind === 'plus_one' ? 'vote' : 'proposal'
                );
                setSubmitted(true);
            } else {
                const data = await response.json();
                if (response.status === 400 && (data.detail?.includes('voto') || data.detail?.includes('propuesta'))) {
                    setAlreadyVoted(true);
                    setSuccessKind('vote');
                    setSubmitted(true);
                } else {
                    setSubmitError(data.detail || 'Error al registrar la propuesta');
                }
            }
        } catch (error) {
            console.error('Error submitting custom proposal:', error);
            setSubmitError('Error al registrar la propuesta');
        } finally {
            setIsSubmitting(false);
        }
    };

    const submitOptionVote = async () => {
        if (selectedOptions.length === 0) return;
        if (!requireName()) return;

        const name = contactName.trim();
        const contactValue = contact.trim();

        setIsSubmitting(true);
        setSubmitError(null);
        setPendingAction(null);
        try {
            const response = await fetch(`${API_BASE_URL}/api/suggestions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    activity_id: activity.id,
                    activity_type: selectedOptions.join(','),
                    comments: comments,
                    contact_name: name,
                    contact: contactValue || null,
                }),
            });

            if (response.ok) {
                rememberContact(name, contactValue);
                setSuccessKind('vote');
                setSubmitted(true);
                onVote();
            } else {
                const data = await response.json();
                if (response.status === 400 && (data.detail?.includes('voto') || data.detail?.includes('propuesta'))) {
                    setAlreadyVoted(true);
                    setSuccessKind('vote');
                    setSubmitted(true);
                } else {
                    setSubmitError(data.detail || 'Error al registrar el voto');
                }
            }
        } catch (error) {
            console.error('Error submitting vote:', error);
        } finally {
            setIsSubmitting(false);
        }
    };

    const requestCustomSubmit = (text: string, asEdit: boolean) => {
        const trimmed = text.trim();
        if (!trimmed) return;
        if (!requireName()) return;
        setSubmitError(null);
        setPendingAction({
            kind: asEdit ? 'edit' : 'propose',
            text: trimmed,
        });
    };

    const requestPlusOne = (text: string) => {
        if (!requireName()) return;
        setSubmitError(null);
        setPendingAction({ kind: 'plus_one', text });
    };

    const handleOptionSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (selectedOptions.length === 0) return;
        if (!requireName()) return;
        setSubmitError(null);
        setPendingAction({ kind: 'vote' });
    };

    const handleCustomSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        requestCustomSubmit(customText, isEditing);
    };

    const confirmPendingAction = () => {
        if (!pendingAction) return;
        if (pendingAction.kind === 'vote') {
            void submitOptionVote();
            return;
        }
        if (!pendingAction.text) return;
        void submitCustomProposal(pendingAction.text, pendingAction.kind);
    };

    const dismissSuccess = () => {
        setSubmitted(false);
        setAlreadyVoted(false);
        setSuccessKind(null);
    };

    const pendingConfirmCopy = (() => {
        if (!pendingAction) {
            return { title: '', message: '', confirmText: t('common.confirm', 'Confirmar') };
        }
        if (pendingAction.kind === 'plus_one') {
            return {
                title: t('activities.suggestions.confirm_plus_one_title'),
                message: t('activities.suggestions.confirm_plus_one_msg', {
                    proposal: pendingAction.text || '',
                }),
                confirmText: t('activities.suggestions.plus_one'),
            };
        }
        if (pendingAction.kind === 'edit') {
            return {
                title: t('activities.suggestions.confirm_edit_title'),
                message: t('activities.suggestions.confirm_edit_msg'),
                confirmText: t('activities.suggestions.save_own'),
            };
        }
        if (pendingAction.kind === 'vote') {
            return {
                title: t('activities.suggestions.confirm_vote_title'),
                message: t('activities.suggestions.confirm_vote_msg'),
                confirmText: t('activities.suggestions.vote_now'),
            };
        }
        return {
            title: t('activities.suggestions.confirm_propose_title'),
            message: t('activities.suggestions.confirm_propose_msg', {
                proposal: pendingAction.text || '',
            }),
            confirmText: t('activities.suggestions.submit_proposal'),
        };
    })();

    const successCopy = (() => {
        if (alreadyVoted) {
            return {
                title: t('activities.suggestions.already_voted_title'),
                message: t('activities.suggestions.already_voted_desc'),
            };
        }
        if (successKind === 'edit') {
            return {
                title: t('common.thanks'),
                message: t('activities.suggestions.edit_recorded'),
            };
        }
        if (successKind === 'proposal') {
            return {
                title: t('common.thanks'),
                message: t('activities.suggestions.proposal_recorded'),
            };
        }
        return {
            title: t('common.thanks'),
            message: t('activities.suggestions.vote_recorded'),
        };
    })();

    const contactFields = (
        <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-widest text-forest/50 ml-1">
                    {t('activities.suggestions.contact_name_label')}
                </label>
                <input
                    type="text"
                    required
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder={t('activities.suggestions.contact_name_placeholder')}
                    className="w-full bg-white/50 border border-forest/10 rounded-xl sm:rounded-2xl px-3 sm:px-5 py-2.5 sm:py-3 text-bark text-sm focus:border-matcha focus:ring-4 focus:ring-matcha/10 outline-none transition-all"
                />
            </div>
            <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-widest text-forest/50 ml-1">
                    {t('activities.suggestions.contact_label')}
                </label>
                <input
                    type="text"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder={t('activities.suggestions.contact_placeholder')}
                    className="w-full bg-white/50 border border-forest/10 rounded-xl sm:rounded-2xl px-3 sm:px-5 py-2.5 sm:py-3 text-bark text-sm focus:border-matcha focus:ring-4 focus:ring-matcha/10 outline-none transition-all"
                />
            </div>
            <p className="col-span-2 text-[10px] sm:text-[11px] text-bark/50 ml-1 leading-snug">
                {t('activities.suggestions.contact_hint')}
            </p>
        </div>
    );

    if (submitted) {
        return (
            <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-white/40 backdrop-blur-md p-8 sm:p-10 rounded-[2.5rem] border border-white/20 shadow-xl text-center space-y-6"
            >
                <div className="text-5xl">{alreadyVoted ? '💡' : '✅'}</div>
                <h3 className="text-xl font-headers text-forest uppercase tracking-widest">
                    {successCopy.title}
                </h3>
                <p className="text-bark/60 text-sm italic">{successCopy.message}</p>
                <button
                    type="button"
                    onClick={dismissSuccess}
                    className="inline-flex items-center justify-center px-8 py-3 bg-forest text-white rounded-full font-headers uppercase tracking-widest text-sm hover:bg-matcha transition-all"
                >
                    {t('activities.suggestions.back_to_board')}
                </button>
            </motion.div>
        );
    }

    return (
        <div className={`relative ${showImage ? 'space-y-8 bg-white/40 backdrop-blur-md p-5 pb-8 md:pt-10 md:pb-12 md:px-12 rounded-[2rem] md:rounded-[2.5rem] border border-white/20 shadow-xl overflow-hidden' : 'h-full min-h-0 flex flex-col'}`}>
            {showImage && activity.image_url && (
                <div className="h-64 md:h-80 -mt-5 -mx-5 md:-mt-10 md:-mx-12 mb-2 overflow-hidden relative">
                    <img src={getImageUrl(activity.image_url)} alt={getTranslated(activity, 'title', i18n.language)} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-white/40 to-transparent" />
                </div>
            )}
            {showShare && (
                <div className="absolute top-4 right-4 z-10">
                    <ShareButton
                        url={`/actividades?activity=${activity.id}`}
                        title={getTranslated(activity, 'title', i18n.language)}
                        text={t('activities.suggestions.share_text')}
                        className="p-3 bg-white/60 backdrop-blur-md rounded-full text-forest hover:bg-forest hover:text-white shadow-sm transition-all focus:outline-none"
                        iconClassName="w-5 h-5"
                        showLabel={true}
                    />
                </div>
            )}
            <div className={`text-center space-y-1 sm:space-y-3 ${!showImage ? 'shrink-0 mb-1.5 sm:mb-4' : ''}`}>
                <h3 className="text-lg sm:text-2xl md:text-3xl font-headers text-forest uppercase tracking-wider leading-tight">{getTranslated(activity, 'title', i18n.language)}</h3>
                {eventWhenLabel && (
                    <p className="inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full bg-matcha/15 text-forest text-[11px] sm:text-xs font-semibold">
                        <span aria-hidden="true">🗓️</span>
                        <span>
                            {eventWhenLabel.dayLabel}
                            <span className="mx-1.5 text-forest/40" aria-hidden="true">·</span>
                            {eventWhenLabel.timeLabel}
                        </span>
                    </p>
                )}
                {activity.description && (
                    <p className="text-bark/60 max-w-xl mx-auto italic text-xs sm:text-sm leading-snug sm:leading-relaxed px-1">
                        {getTranslated(activity, 'description', i18n.language)}
                    </p>
                )}
            </div>

            {hasFixedOptions && (
                <form onSubmit={handleOptionSubmit} className={`max-w-xl mx-auto space-y-8 ${!showImage && !isOpenBoard ? 'flex-1 min-h-0 overflow-y-auto custom-scrollbar' : !showImage ? 'shrink-0 mb-4' : ''}`}>
                    <div className="flex flex-col gap-3">
                        {options.map((option: any) => {
                            const votes = userSuggestions.filter(s => s.activity_id === activity.id && s.activity_type?.split(',').map(x => x.trim()).includes(option.id)).length;
                            const isSelected = selectedOptions.includes(option.id);
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    onClick={() => {
                                        if (isMultiple) {
                                            setSelectedOptions(prev => prev.includes(option.id) ? prev.filter(x => x !== option.id) : [...prev, option.id]);
                                        } else {
                                            setSelectedOptions(isSelected ? [] : [option.id]);
                                        }
                                    }}
                                    className={`group relative w-full px-4 py-4 md:px-8 md:py-5 rounded-2xl border-2 transition-all duration-300 flex items-center justify-between gap-4 ${isSelected ? 'border-matcha bg-matcha/10 shadow-md scale-[1.02]' : 'border-forest/5 bg-white/50 hover:border-matcha/30 hover:bg-white'}`}
                                >
                                    <div className="flex items-center gap-4">
                                        <span className="text-2xl group-hover:scale-110 transition-transform duration-300">{option.icon}</span>
                                        <span className={`text-xs font-bold uppercase tracking-widest text-left ${isSelected ? 'text-forest' : 'text-bark/70'}`}>{option.title}</span>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        {votes > 0 && <span className="text-[10px] font-bold text-matcha bg-matcha/10 px-3 py-1 rounded-full">{votes} {votes === 1 ? t('activities.suggestions.voto_unit') : t('activities.suggestions.voto_plural')}</span>}
                                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'border-matcha bg-matcha' : 'border-forest/20'}`}>
                                            {isSelected && <span className="text-[10px] text-white">✓</span>}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>

                    <div className="space-y-4 pt-4 border-t border-forest/5">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-forest/50 ml-1">{t('activities.suggestions.label_comments')}</label>
                        <textarea
                            rows={2}
                            value={comments}
                            onChange={(e) => setComments(e.target.value)}
                            placeholder={t('activities.suggestions.placeholder_comments')}
                            className="w-full bg-white/50 border border-forest/10 rounded-2xl px-6 py-4 text-bark text-sm focus:border-matcha focus:ring-4 focus:ring-matcha/10 outline-none transition-all resize-none"
                        />
                    </div>

                    {contactFields}

                    <button type="submit" disabled={isSubmitting || selectedOptions.length === 0 || !hasName} className="w-full py-4 bg-forest text-white rounded-full font-headers uppercase tracking-widest text-sm hover:bg-matcha hover:shadow-xl hover:-translate-y-1 transition-all duration-300 disabled:opacity-20">
                        {isSubmitting ? t('common.sending') : t('activities.suggestions.vote_now')}
                    </button>
                    {submitError && !isOpenBoard && <p className="text-red-500 text-xs text-center font-bold animate-pulse">⚠️ {submitError}</p>}
                </form>
            )}

            {isOpenBoard && (
                <div className={`max-w-3xl mx-auto w-full ${hasFixedOptions ? 'pt-4 border-t border-forest/10' : ''} ${!showImage ? 'flex-1 min-h-0 flex flex-col gap-2 sm:gap-3 overflow-hidden' : 'space-y-8'}`}>
                    {hasFixedOptions && (
                        <p className={`text-center text-sm text-bark/60 italic ${!showImage ? 'shrink-0' : ''}`}>
                            {t('activities.suggestions.or_propose')}
                        </p>
                    )}

                    <div className={`space-y-2 sm:space-y-3 ${!showImage ? 'flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar pr-1' : ''}`}>
                        <p className="text-[10px] font-bold uppercase tracking-widest text-forest/40 shrink-0">
                            {t('activities.suggestions.proposals_heading', 'Propuestas')}
                            {customProposals.length > 0 ? ` · ${customProposals.length}` : ''}
                        </p>
                        {loadingProposals && customProposals.length === 0 ? (
                            <p className="text-center text-sm text-bark/40">{t('common.loading', 'Cargando...')}</p>
                        ) : customProposals.length === 0 ? (
                            <p className="text-center text-sm text-bark/50 italic py-4">
                                {t('activities.suggestions.empty_proposals')}
                            </p>
                        ) : (
                            customProposals.map((proposal) => {
                                const isMine = Boolean(
                                    myProposal && myProposal.toLowerCase() === proposal.text.toLowerCase()
                                );
                                return (
                                    <div
                                        key={proposal.text}
                                        className={`w-full px-3 py-3 sm:px-4 sm:py-4 md:px-6 md:py-5 rounded-2xl border-2 flex items-center justify-between gap-2 sm:gap-3 ${isMine ? 'border-matcha bg-matcha/10' : 'border-forest/5 bg-white/50'}`}
                                    >
                                        <div
                                            className="shrink-0 flex items-center justify-center min-w-[3.25rem] min-h-[3.25rem] px-2 py-1.5 rounded-xl bg-matcha/15"
                                            title={t('activities.suggestions.votes_total_hint')}
                                            aria-label={`${proposal.votes} ${proposal.votes === 1 ? t('activities.suggestions.voto_unit') : t('activities.suggestions.voto_plural')}`}
                                        >
                                            <span className="text-lg md:text-xl font-headers font-bold text-forest tabular-nums leading-none">
                                                {proposal.votes}
                                            </span>
                                        </div>
                                        <div className="flex-1 min-w-0 text-left">
                                            <p className="text-sm text-forest break-words">
                                                <span className="font-medium">{proposal.text}</span>
                                                {showProposerNames && proposal.names && proposal.names.length > 0 && (
                                                    <span className="text-[11px] font-normal text-bark/60 whitespace-nowrap">
                                                        {' · '}{proposal.names.join(' · ')}
                                                    </span>
                                                )}
                                            </p>
                                        </div>
                                        {isMine ? (
                                            <div className="shrink-0 flex flex-col sm:flex-row gap-2">
                                                <button
                                                    type="button"
                                                    disabled={isSubmitting}
                                                    onClick={() => startEdit(proposal.text)}
                                                    className="px-3 py-2 rounded-full border border-forest/20 text-forest text-[10px] font-headers uppercase tracking-widest hover:bg-forest hover:text-white transition-all disabled:opacity-30"
                                                >
                                                    {t('activities.suggestions.edit_own')}
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isSubmitting}
                                                    onClick={requestDeleteMyProposal}
                                                    className="px-3 py-2 rounded-full border border-red-200 text-red-600 text-[10px] font-headers uppercase tracking-widest hover:bg-red-50 transition-all disabled:opacity-30"
                                                >
                                                    {t('activities.suggestions.delete_own')}
                                                </button>
                                            </div>
                                        ) : myProposal ? (
                                            <span className="shrink-0 px-3 py-2 text-[10px] font-headers uppercase tracking-widest text-bark/30">
                                                {t('activities.suggestions.supported')}
                                            </span>
                                        ) : (
                                            <button
                                                type="button"
                                                disabled={isSubmitting}
                                                onClick={() => requestPlusOne(proposal.text)}
                                                className="shrink-0 px-4 py-2 rounded-full bg-forest text-white text-xs font-headers uppercase tracking-widest hover:bg-matcha transition-all disabled:opacity-30 disabled:cursor-default"
                                            >
                                                {t('activities.suggestions.plus_one')}
                                            </button>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {(isEditing || !myProposal) && (
                        <form
                            onSubmit={handleCustomSubmit}
                            className={`space-y-2.5 sm:space-y-4 ${!showImage ? 'shrink-0 pt-3 sm:pt-4 border-t border-forest/10 bg-bone/50 -mx-3 sm:-mx-6 md:-mx-8 px-3 sm:px-6 md:px-8 pb-[max(0.5rem,env(safe-area-inset-bottom))]' : ''}`}
                        >
                            {isEditing && (
                                <p className="text-xs font-medium text-matcha">
                                    {t('activities.suggestions.editing_own')}
                                </p>
                            )}
                            <div className="space-y-1.5">
                                <label className="text-[10px] font-bold uppercase tracking-widest text-forest/50 ml-1">{proposalLabel}</label>
                                <input
                                    type="text"
                                    value={customText}
                                    onChange={(e) => setCustomText(e.target.value)}
                                    placeholder={t('activities.suggestions.placeholder_custom_poll')}
                                    className="w-full bg-white/50 border border-forest/10 rounded-xl sm:rounded-2xl px-4 sm:px-6 py-2.5 sm:py-4 text-bark text-sm focus:border-matcha focus:ring-4 focus:ring-matcha/10 outline-none transition-all"
                                />
                            </div>

                            {!hasFixedOptions && contactFields}

                            <div className={`flex gap-2 sm:gap-3 ${isEditing ? 'flex-col sm:flex-row' : ''}`}>
                                <button
                                    type="submit"
                                    disabled={isSubmitting || !customText.trim() || !hasName}
                                    className="flex-1 py-3 sm:py-4 bg-forest text-white rounded-full font-headers uppercase tracking-widest text-sm hover:bg-matcha hover:shadow-xl hover:-translate-y-1 transition-all duration-300 disabled:opacity-20"
                                >
                                    {isSubmitting
                                        ? t('common.sending')
                                        : isEditing
                                            ? t('activities.suggestions.save_own')
                                            : t('activities.suggestions.submit_proposal')}
                                </button>
                                {isEditing && (
                                    <button
                                        type="button"
                                        disabled={isSubmitting}
                                        onClick={cancelEdit}
                                        className="px-6 py-4 border-2 border-forest/10 text-forest rounded-full font-headers uppercase tracking-widest text-sm hover:bg-forest/5 transition-all disabled:opacity-20"
                                    >
                                        {t('common.cancel', 'Cancelar')}
                                    </button>
                                )}
                            </div>
                            {submitError && <p className="text-red-500 text-xs text-center font-bold animate-pulse">⚠️ {submitError}</p>}
                        </form>
                    )}
                    {!isEditing && myProposal && submitError && (
                        <p className="text-red-500 text-xs text-center font-bold animate-pulse shrink-0">⚠️ {submitError}</p>
                    )}
                </div>
            )}

            <ConfirmModal
                isOpen={showDeleteConfirm}
                onClose={() => setShowDeleteConfirm(false)}
                onConfirm={deleteMyProposal}
                title={t('activities.suggestions.delete_own')}
                message={t('activities.suggestions.confirm_delete_own')}
                confirmText={t('activities.suggestions.delete_own')}
                cancelText={t('common.cancel', 'Cancelar')}
                type="danger"
                zIndex="z-[220]"
            />
            <ConfirmModal
                isOpen={Boolean(pendingAction)}
                onClose={() => setPendingAction(null)}
                onConfirm={confirmPendingAction}
                title={pendingConfirmCopy.title}
                message={pendingConfirmCopy.message}
                confirmText={pendingConfirmCopy.confirmText}
                cancelText={t('common.cancel', 'Cancelar')}
                type="info"
                zIndex="z-[220]"
            />
        </div>
    );
};

export default DynamicPoll;
