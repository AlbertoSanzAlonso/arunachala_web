import React, { useEffect, useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    CheckCircleIcon,
    XMarkIcon,
    EyeIcon,
    UserGroupIcon,
    TrashIcon,
    PencilIcon,
    EnvelopeIcon,
    ChevronDownIcon,
    BoltIcon,
    Bars3CenterLeftIcon,
    ChatBubbleLeftEllipsisIcon,
    MegaphoneIcon,
    MagnifyingGlassIcon,
    ArchiveBoxIcon,
    ArrowPathIcon,
} from '@heroicons/react/24/outline';
import { Disclosure, Dialog, Transition } from '@headlessui/react';
import { API_BASE_URL } from '../../config';
import { useAuth } from '../../context/AuthContext';
import EmailSubsModal from './EmailSubsModal';
import ConfirmModal from '../../components/ui/modals/ConfirmModal';
import { activityPublicPath } from '../../utils/activityPaths';

interface ActivityItem {
    id: number;
    type: string;
    action: string;
    title: string;
    timestamp: string;
    author_name?: string;
}

interface SuggestionSupporter {
    name?: string | null;
    contact?: string | null;
    id?: number;
}

interface ActivitySuggestion {
    id: number;
    title: string;
    description: string;
    type: string;
    slug?: string | null;
    is_active?: boolean;
    activity_data?: Record<string, any> | null;
    vote_results?: Record<string, number>;
    user_comments?: {
        id?: number;
        text: string;
        option: string;
        date: string;
        votes?: number;
        contact_name?: string | null;
        contact?: string | null;
        supporters?: SuggestionSupporter[];
        suggestion_ids?: number[];
    }[];
}

interface Subscription {
    id: number;
    email: string;
    first_name?: string;
    language: string;
    created_at: string;
    is_active: boolean;
    is_confirmed: boolean;
}

function formatTimeAgo(timestamp: string): string {
    const now = new Date();
    const past = new Date(timestamp);
    const diffMs = now.getTime() - past.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Ahora mismo';
    if (diffMins < 60) return `Hace ${diffMins} min`;
    if (diffHours < 24) return `Hace ${diffHours} ${diffHours === 1 ? 'hora' : 'horas'}`;
    if (diffDays < 7) return `Hace ${diffDays} ${diffDays === 1 ? 'día' : 'días'}`;
    return past.toLocaleDateString('es-ES');
}

export default function DashboardHome() {
    const location = useLocation();
    const navigate = useNavigate();
    const { logout } = useAuth();
    const [notification, setNotification] = useState<{ type: string; message: string } | null>(null);
    const [activities, setActivities] = useState<ActivityItem[]>([]);
    const [suggestions, setSuggestions] = useState<ActivitySuggestion[]>([]);
    const [generalProposals, setGeneralProposals] = useState<{ id: number; text: string; comments: string; date: string; status: string; contact_name?: string | null; contact?: string | null }[]>([]);
    const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
    const [subscriberSearch, setSubscriberSearch] = useState('');
    const [hideSuggestionsAlert, setHideSuggestionsAlert] = useState(() => {
        return parseInt(localStorage.getItem('dash_dismissed_proposals') || '0', 10);
    });
    const [hideSubscribersAlert, setHideSubscribersAlert] = useState(() => {
        return parseInt(localStorage.getItem('dash_dismissed_subscribers') || '0', 10);
    });
    const [lastSubViewTime, setLastSubViewTime] = useState(() => {
        return localStorage.getItem('dash_last_sub_view') || new Date(Date.now() - 7 * 86400000).toISOString();
    });
    const [lastBlogDismissTime, setLastBlogDismissTime] = useState(() => {
        return parseInt(localStorage.getItem('dash_dismissed_blog_time') || '0', 10);
    });
    const [confirmShareId, setConfirmShareId] = useState<number | null>(null);
    const [shareNotifySubscribers, setShareNotifySubscribers] = useState(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(true);
    const [selectedComment, setSelectedComment] = useState<{ id?: number; text: string; comments?: string; option: string; date: string; votes?: number; contact_name?: string | null; contact?: string | null; supporters?: SuggestionSupporter[] } | null>(null);
    const [showCommentModal, setShowCommentModal] = useState(false);
    const [selectedPoll, setSelectedPoll] = useState<ActivitySuggestion | null>(null);
    const [showPollComments, setShowPollComments] = useState(false);
    const [editingPollProposalKey, setEditingPollProposalKey] = useState<string | null>(null);
    const [editingPollProposalText, setEditingPollProposalText] = useState('');
    const [isSavingPollProposal, setIsSavingPollProposal] = useState(false);
    const [stats, setStats] = useState<any>(null);
    const [rankings, setRankings] = useState<any[]>([]);
    const [activitiesLimit, setActivitiesLimit] = useState(5);
    const [rankingsLimit, setRankingsLimit] = useState(5);

    // New bulk actions
    const [selectedSubscribers, setSelectedSubscribers] = useState<Set<string>>(new Set());
    const [showEmailModal, setShowEmailModal] = useState(false);
    const [isDeletingSubs, setIsDeletingSubs] = useState(false);
    const [isSendingEmail, setIsSendingEmail] = useState(false);
    const [confirmAction, setConfirmAction] = useState<{
        title: string;
        message: string;
        onConfirm: () => void;
        type?: 'danger' | 'warning' | 'info';
        confirmText?: string;
    } | null>(null);

    const fetchData = useCallback(async () => {
        const token = sessionStorage.getItem('access_token');
        if (!token) {
            logout('Sesión no válida. Inicia sesión de nuevo.');
            navigate('/login', { replace: true });
            return;
        }

        const headers = { 'Authorization': `Bearer ${token}` };

        const handleUnauthorized = (res: Response): boolean => {
            if (res.status === 401) {
                logout('Tu sesión ha expirado. Vuelve a iniciar sesión.');
                navigate('/login', { replace: true });
                return true;
            }
            return false;
        };

        const fetchJson = async <T,>(url: string, fallback: T): Promise<T> => {
            try {
                const res = await fetch(url, { headers });
                if (handleUnauthorized(res)) return fallback;
                if (!res.ok) return fallback;
                return await res.json();
            } catch (e) {
                console.error(e);
                return fallback;
            }
        };

        const fetchJsonArray = async (url: string): Promise<any[]> => {
            const data = await fetchJson(url, [] as any[]);
            return Array.isArray(data) ? data : [];
        };

        try {
            const [statsData, activitiesData, activitiesRaw, proposalsData, rankingsData, subsData] =
                await Promise.all([
                    fetchJson(`${API_BASE_URL}/api/dashboard/stats`, null),
                    fetchJsonArray(`${API_BASE_URL}/api/dashboard/recent-activity?limit=${activitiesLimit}`),
                    fetch(`${API_BASE_URL}/api/activities?active_only=false`).then(async (res) => {
                        if (!res.ok) return [];
                        const data = await res.json();
                        return Array.isArray(data) ? data : [];
                    }),
                    fetchJsonArray(`${API_BASE_URL}/api/suggestions/general-proposals`),
                    fetchJsonArray(`${API_BASE_URL}/api/content/ranking?limit=${rankingsLimit}`),
                    fetchJsonArray(`${API_BASE_URL}/api/subscriptions/`),
                ]);

            setStats(statsData);
            setActivities(activitiesData);
            setSuggestions(activitiesRaw.filter((a: any) => a.type === 'sugerencia'));
            setGeneralProposals(proposalsData);
            setRankings(rankingsData);
            setSubscriptions(subsData);
        } finally {
            setIsLoading(false);
            setIsLoadingSuggestions(false);
        }
    }, [activitiesLimit, rankingsLimit, logout, navigate]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    useEffect(() => {
        if (location.state?.notification) {
            setNotification(location.state.notification);
            const timer = setTimeout(() => setNotification(null), 5000);
            window.history.replaceState({}, document.title);
            return () => clearTimeout(timer);
        }
    }, [location]);



    const deleteGeneralProposal = async (id: number) => {
        setConfirmAction({
            title: 'Eliminar Propuesta',
            message: '¿Estás seguro de que quieres eliminar esta propuesta? No se podrá recuperar.',
            confirmText: 'Eliminar',
            type: 'danger',
            onConfirm: async () => {
                const token = sessionStorage.getItem('access_token');
                const res = await fetch(`${API_BASE_URL}/api/suggestions/general-proposals?id=${id}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (res.ok) {
                    setGeneralProposals(prev => prev.filter(p => p.id !== id));
                    setConfirmDeleteId(null);
                    setNotification({ type: 'success', message: '✅ Propuesta eliminada' });
                }
                setConfirmAction(null);
            }
        });
    };

    const pollProposalKey = (comment: NonNullable<ActivitySuggestion['user_comments']>[number]) =>
        `${comment.option}::${comment.text}::${comment.date}::${comment.id ?? ''}`;

    const startEditPollProposal = (comment: NonNullable<ActivitySuggestion['user_comments']>[number]) => {
        if (comment.option !== 'custom') {
            setNotification({ type: 'error', message: 'Solo se pueden editar las propuestas públicas' });
            return;
        }
        setEditingPollProposalKey(pollProposalKey(comment));
        setEditingPollProposalText(comment.text);
    };

    const cancelEditPollProposal = () => {
        setEditingPollProposalKey(null);
        setEditingPollProposalText('');
    };

    const savePollProposal = async (comment: NonNullable<ActivitySuggestion['user_comments']>[number]) => {
        if (!selectedPoll) return;
        const nextText = editingPollProposalText.trim();
        if (!nextText) {
            setNotification({ type: 'error', message: '❌ El texto no puede estar vacío' });
            return;
        }
        if (nextText === comment.text) {
            cancelEditPollProposal();
            return;
        }

        const token = sessionStorage.getItem('access_token');
        setIsSavingPollProposal(true);
        try {
            const res = await fetch(`${API_BASE_URL}/api/suggestions/custom-group`, {
                method: 'PUT',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    activity_id: selectedPoll.id,
                    text: comment.text,
                    new_text: nextText,
                }),
            });

            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                const savedText = data.text || nextText;
                const patchComment = (c: NonNullable<ActivitySuggestion['user_comments']>[number]) =>
                    c.option === comment.option && c.text === comment.text && c.date === comment.date
                        ? { ...c, text: savedText }
                        : c;

                setSelectedPoll((prev) =>
                    prev
                        ? { ...prev, user_comments: (prev.user_comments || []).map(patchComment) }
                        : prev
                );
                setSuggestions((prev) =>
                    prev.map((s) =>
                        s.id === selectedPoll.id
                            ? { ...s, user_comments: (s.user_comments || []).map(patchComment) }
                            : s
                    )
                );
                cancelEditPollProposal();
                setNotification({ type: 'success', message: '✅ Propuesta actualizada' });
            } else {
                const data = await res.json().catch(() => ({}));
                setNotification({ type: 'error', message: `❌ ${data.detail || 'Error al actualizar'}` });
            }
        } catch (error) {
            console.error(error);
            setNotification({ type: 'error', message: '❌ Error al actualizar' });
        } finally {
            setIsSavingPollProposal(false);
        }
    };

    const deletePollProposal = (comment: NonNullable<ActivitySuggestion['user_comments']>[number]) => {
        if (!selectedPoll) return;
        const label = comment.text?.slice(0, 60) || 'esta propuesta';
        setConfirmAction({
            title: 'Eliminar propuesta',
            message: `¿Eliminar "${label}"? Se borrarán todos los votos asociados.`,
            confirmText: 'Eliminar',
            type: 'danger',
            onConfirm: async () => {
                const token = sessionStorage.getItem('access_token');
                try {
                    let res: Response;
                    if (comment.option === 'custom') {
                        const qs = new URLSearchParams({
                            activity_id: String(selectedPoll.id),
                            text: comment.text,
                        });
                        res = await fetch(`${API_BASE_URL}/api/suggestions/custom-group?${qs}`, {
                            method: 'DELETE',
                            headers: { Authorization: `Bearer ${token}` },
                        });
                    } else if (comment.id) {
                        res = await fetch(`${API_BASE_URL}/api/suggestions/${comment.id}`, {
                            method: 'DELETE',
                            headers: { Authorization: `Bearer ${token}` },
                        });
                    } else {
                        setNotification({ type: 'error', message: '❌ No se pudo identificar la propuesta' });
                        setConfirmAction(null);
                        return;
                    }

                    if (res.ok) {
                        cancelEditPollProposal();
                        setSelectedPoll((prev) =>
                            prev
                                ? {
                                      ...prev,
                                      user_comments: (prev.user_comments || []).filter((c) => c !== comment),
                                  }
                                : prev
                        );
                        setSuggestions((prev) =>
                            prev.map((s) =>
                                s.id === selectedPoll.id
                                    ? {
                                          ...s,
                                          user_comments: (s.user_comments || []).filter(
                                              (c) => !(c.option === comment.option && c.text === comment.text && c.date === comment.date)
                                          ),
                                      }
                                    : s
                            )
                        );
                        setNotification({ type: 'success', message: '✅ Propuesta eliminada' });
                        fetchData();
                    } else {
                        const data = await res.json().catch(() => ({}));
                        setNotification({ type: 'error', message: data.detail || '❌ Error al eliminar' });
                    }
                } catch {
                    setNotification({ type: 'error', message: '❌ Error al eliminar' });
                } finally {
                    setConfirmAction(null);
                }
            },
        });
    };

    const shareGeneralProposal = async (id: number, notify = shareNotifySubscribers) => {
        const token = sessionStorage.getItem('access_token');
        const qs = notify ? '?notify_subscribers=true' : '?notify_subscribers=false';
        const res = await fetch(`${API_BASE_URL}/api/suggestions/general-proposals/${id}/share${qs}`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            setGeneralProposals(prev => prev.filter(p => p.id !== id));
            setShowCommentModal(false);
            setConfirmShareId(null);
            setShareNotifySubscribers(false);
            setNotification({
                type: 'success',
                message: notify
                    ? '✅ Sugerencia publicada y email enviado a suscriptores'
                    : '✅ Sugerencia publicada en Actividades (sin emails)',
            });
            fetchData();
        } else {
            setNotification({ type: 'error', message: '❌ Error al compartir la sugerencia' });
        }
    };

    const deleteSubscription = async (email: string) => {
        const token = sessionStorage.getItem('access_token');
        const res = await fetch(`${API_BASE_URL}/api/subscriptions/${email}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            setSubscriptions(prev => prev.filter(s => s.email !== email));
        }
    };

    const currentLastSubView = new Date(lastSubViewTime).getTime();
    const safeActivities = Array.isArray(activities) ? activities : [];
    const safeSubscriptions = Array.isArray(subscriptions) ? subscriptions : [];
    const safeGeneralProposals = Array.isArray(generalProposals) ? generalProposals : [];

    const newSubscribers = safeSubscriptions.filter(s => {
        const subDate = new Date(s.created_at).getTime();
        return !isNaN(subDate) && subDate > currentLastSubView;
    });
    const newSubscribersCount = newSubscribers.length;

    const unreadProposals = safeGeneralProposals.filter(p => p.status === 'pending');

    const filteredSubscriptions = safeSubscriptions.filter(sub =>
        sub.email.toLowerCase().includes(subscriberSearch.toLowerCase()) ||
        (sub.first_name && sub.first_name.toLowerCase().includes(subscriberSearch.toLowerCase()))
    );

    const sortedSubscriptions = [...filteredSubscriptions].sort((a, b) => {
        const isNewA = new Date(a.created_at) > new Date(lastSubViewTime);
        const isNewB = new Date(b.created_at) > new Date(lastSubViewTime);
        if (isNewA && !isNewB) return -1;
        if (!isNewA && isNewB) return 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    const newBlogActivities = safeActivities.filter(a =>
        a.type === 'content' &&
        a.action === 'created' &&
        a.title.includes('Artículo') &&
        a.author_name === 'ArunachalaBot' &&
        new Date(a.timestamp).getTime() > lastBlogDismissTime
    );

    // Bulk action handlers
    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.checked) {
            setSelectedSubscribers(new Set(filteredSubscriptions.map(s => s.email)));
        } else {
            setSelectedSubscribers(new Set());
        }
    };

    const handleSelectSubscriber = (email: string) => {
        const newSet = new Set(selectedSubscribers);
        if (newSet.has(email)) newSet.delete(email);
        else newSet.add(email);
        setSelectedSubscribers(newSet);
    };

    const handleBulkDelete = async () => {
        if (selectedSubscribers.size === 0) return;
        setConfirmAction({
            title: 'Eliminar Suscriptores',
            message: `¿Estás seguro de que quieres eliminar ${selectedSubscribers.size} suscriptor(es)? Esta acción no se puede deshacer.`,
            confirmText: 'Sí, eliminar',
            type: 'danger',
            onConfirm: async () => {
                setIsDeletingSubs(true);
                const token = sessionStorage.getItem('access_token');
                try {
                    const res = await fetch(`${API_BASE_URL}/api/subscriptions/bulk-delete`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ emails: Array.from(selectedSubscribers) })
                    });
                    if (res.ok) {
                        setSubscriptions(prev => prev.filter(s => !selectedSubscribers.has(s.email)));
                        setSelectedSubscribers(new Set());
                        setNotification({ type: 'success', message: `✅ ${selectedSubscribers.size} suscriptor(es) eliminado(s)` });
                    }
                } catch {
                    setNotification({ type: 'error', message: '❌ Error al eliminar' });
                } finally {
                    setIsDeletingSubs(false);
                    setConfirmAction(null);
                }
            }
        });
    };

    const handleSendBulkEmail = async (subject: string, content: string) => {
        if (selectedSubscribers.size === 0 || !subject || !content) return;
        setIsSendingEmail(true);
        const token = sessionStorage.getItem('access_token');
        try {
            const res = await fetch(`${API_BASE_URL}/api/subscriptions/send-email`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    emails: Array.from(selectedSubscribers),
                    subject,
                    content
                })
            });
            if (res.ok) {
                setShowEmailModal(false);
                setSelectedSubscribers(new Set());
                setNotification({ type: 'success', message: '✅ Correos en proceso de envío' });
            } else {
                setNotification({ type: 'error', message: '❌ Error enviando mail' });
            }
        } catch {
            setNotification({ type: 'error', message: '❌ Error en la red' });
        } finally {
            setIsSendingEmail(false);
        }
    };

    const applyShowProposerNames = async (poll: ActivitySuggestion, enabled: boolean) => {
        const token = sessionStorage.getItem('access_token');
        const applyLocal = (item: ActivitySuggestion) =>
            item.id === poll.id
                ? { ...item, activity_data: { ...(item.activity_data || {}), show_proposer_names: enabled } }
                : item;

        try {
            let res = await fetch(`${API_BASE_URL}/api/activities/${poll.id}/proposer-names`, {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ enabled }),
            });

            // Fallback hasta que Coolify despliegue el PATCH: GET + merge + PUT sin pisar activity_data
            if (res.status === 404 || res.status === 405) {
                const currentRes = await fetch(`${API_BASE_URL}/api/activities/${poll.id}`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                if (!currentRes.ok) {
                    setNotification({ type: 'error', message: '❌ No se pudo leer la votación actual' });
                    return;
                }
                const current = await currentRes.json();
                const mergedData = {
                    ...(current.activity_data || {}),
                    show_proposer_names: enabled,
                };
                const formData = new FormData();
                formData.append('title', current.title || poll.title);
                formData.append('type', current.type || poll.type || 'sugerencia');
                if (current.description != null) formData.append('description', current.description);
                if (current.location != null) formData.append('location', current.location);
                if (current.price != null) formData.append('price', current.price);
                if (current.start_date) formData.append('start_date', new Date(current.start_date).toISOString());
                if (current.end_date) formData.append('end_date', new Date(current.end_date).toISOString());
                if (typeof current.is_active === 'boolean') formData.append('is_active', String(current.is_active));
                formData.append('activity_data', JSON.stringify(mergedData));

                res = await fetch(`${API_BASE_URL}/api/activities/${poll.id}`, {
                    method: 'PUT',
                    headers: { Authorization: `Bearer ${token}` },
                    body: formData,
                });
            }

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                setNotification({ type: 'error', message: data.detail || '❌ No se pudo actualizar la visibilidad de nombres' });
                return;
            }
            setSuggestions((prev) => prev.map(applyLocal));
            setSelectedPoll((prev) => (prev && prev.id === poll.id ? applyLocal(prev) : prev));
            setNotification({
                type: 'success',
                message: enabled
                    ? '✅ Nombres visibles en la web pública'
                    : '✅ Nombres ocultos en la web pública',
            });
        } catch {
            setNotification({ type: 'error', message: '❌ Error al actualizar' });
        }
    };

    const requestShowProposerNames = (poll: ActivitySuggestion, enabled: boolean) => {
        setConfirmAction({
            title: enabled ? 'Mostrar nombres en público' : 'Ocultar nombres en público',
            message: enabled
                ? 'Los visitantes de la web verán los nombres de quienes proponen o apoyan cada idea. ¿Quieres activarlo?'
                : 'Los nombres dejarán de mostrarse en la web pública (solo se verán en el panel). ¿Quieres ocultarlos?',
            confirmText: enabled ? 'Mostrar nombres' : 'Ocultar nombres',
            type: 'warning',
            onConfirm: async () => {
                try {
                    await applyShowProposerNames(poll, enabled);
                } finally {
                    setConfirmAction(null);
                }
            },
        });
    };

    const setPollActiveState = async (id: number, isActive: boolean) => {
        const token = sessionStorage.getItem('access_token');
        const formData = new FormData();
        formData.append('is_active', String(isActive));
        const res = await fetch(`${API_BASE_URL}/api/activities/${id}`, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}` },
            body: formData,
        });
        if (!res.ok) {
            throw new Error('No se pudo actualizar el estado de la votación');
        }
        setSuggestions((prev) =>
            prev.map((s) => (s.id === id ? { ...s, is_active: isActive } : s))
        );
    };

    const archiveActivePoll = (id: number) => {
        setConfirmAction({
            title: 'Archivar Votación',
            message:
                'La votación dejará de mostrarse como activa (y en la web pública), pero quedará guardada en el archivo para consultarla cuando quieras.',
            confirmText: 'Archivar',
            type: 'warning',
            onConfirm: async () => {
                try {
                    await setPollActiveState(id, false);
                    setNotification({ type: 'success', message: '✅ Votación archivada' });
                } catch (error) {
                    console.error(error);
                    setNotification({ type: 'success', message: '❌ No se pudo archivar la votación' });
                } finally {
                    setConfirmAction(null);
                }
            },
        });
    };

    const restoreArchivedPoll = (id: number) => {
        setConfirmAction({
            title: 'Restaurar Votación',
            message:
                'La votación volverá a aparecer en «Votaciones Activas» y en la web pública. ¿Quieres restaurarla?',
            confirmText: 'Restaurar',
            type: 'info',
            onConfirm: async () => {
                try {
                    await setPollActiveState(id, true);
                    setNotification({ type: 'success', message: '✅ Votación restaurada' });
                } catch (error) {
                    console.error(error);
                    setNotification({ type: 'success', message: '❌ No se pudo restaurar la votación' });
                } finally {
                    setConfirmAction(null);
                }
            },
        });
    };

    const deleteActivePoll = async (id: number) => {
        setConfirmAction({
            title: 'Borrar Votación',
            message:
                '¿Estás seguro de que quieres borrar esta votación de forma permanente? Se perderán todos los votos y propuestas asociados.',
            confirmText: 'Borrar',
            type: 'danger',
            onConfirm: async () => {
                const token = sessionStorage.getItem('access_token');
                try {
                    const res = await fetch(`${API_BASE_URL}/api/activities/${id}`, {
                        method: 'DELETE',
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    if (res.ok) {
                        setSuggestions(prev => prev.filter(s => s.id !== id));
                        setSelectedPoll((prev) => (prev?.id === id ? null : prev));
                        setShowPollComments(false);
                        setNotification({ type: 'success', message: '✅ Votación borrada' });
                    }
                } catch (error) {
                    console.error(error);
                } finally {
                    setConfirmAction(null);
                }
            }
        });
    };

    const activeSuggestions = suggestions.filter((s) => s.is_active !== false);
    const archivedSuggestions = suggestions.filter((s) => s.is_active === false);

    const navigateToEdit = (type: string, id: number, category?: string) => {
        if (type === 'content' || type === 'article' || type === 'meditation') {
            const params = new URLSearchParams();
            params.set('edit', id.toString());
            if (category) params.set('category', category);
            window.location.href = `/dashboard/content?${params.toString()}`;
        } else if (type === 'schedule') {
            window.location.href = `/dashboard/schedule`;
        } else if (type === 'yoga_class') {
            window.location.href = `/dashboard/classes`;
        }
    };

    return (
        <div className="space-y-10 sm:space-y-12 max-w-7xl mx-auto pb-20 px-4 sm:px-0">
            <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 font-headers">Vista General</h2>

            {/* Notifications */}
            <div className="space-y-4">
                {notification && (
                    <div className="rounded-xl bg-green-50 p-4 border border-green-200 shadow-sm flex items-center justify-between transition-all">
                        <div className="flex items-center">
                            <CheckCircleIcon className="h-5 w-5 text-green-600 mr-3" />
                            <p className="text-sm font-medium text-green-800">{notification.message}</p>
                        </div>
                        <button onClick={() => setNotification(null)} className="text-green-600 hover:text-green-800 p-1"><XMarkIcon className="h-5 w-5" /></button>
                    </div>
                )}
                {newBlogActivities.length > 0 && (
                    <div className="rounded-xl bg-orange-50 p-4 border border-orange-200 shadow-sm flex flex-col sm:flex-row sm:items-center gap-3 animate-in slide-in-from-top-2">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="p-2 bg-orange-100 rounded-lg shrink-0"><MegaphoneIcon className="w-5 h-5 text-orange-600" /></div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-bold text-orange-900">Nuevo artículo publicado</h4>
                                <p className="text-xs text-orange-700 break-words">Se ha publicado de forma automática por el asistente de Inteligencia Artificial: {newBlogActivities[0].title.replace('Nuevo Artículo:', '').trim()}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <button onClick={() => {
                                const latestTime = Math.max(...newBlogActivities.map(a => new Date(a.timestamp).getTime()));
                                localStorage.setItem('dash_dismissed_blog_time', String(latestTime));
                                setLastBlogDismissTime(latestTime);
                                window.location.href = '/dashboard/content?category=blog';
                            }} className="text-sm font-bold text-orange-600 hover:text-orange-800 transition-colors whitespace-nowrap">Ver en Gestor de Contenidos</button>
                            <button onClick={() => {
                                const latestTime = Math.max(...newBlogActivities.map(a => new Date(a.timestamp).getTime()));
                                localStorage.setItem('dash_dismissed_blog_time', String(latestTime));
                                setLastBlogDismissTime(latestTime);
                            }} className="p-2 hover:bg-orange-100 rounded-full text-orange-500 hover:text-orange-700 transition-colors shrink-0" title="Cerrar aviso"><XMarkIcon className="h-5 w-5" /></button>
                        </div>
                    </div>
                )}
                {newSubscribersCount > 0 && newSubscribersCount > hideSubscribersAlert && (
                    <div className="rounded-xl bg-blue-50 p-4 border border-blue-200 shadow-sm flex flex-col sm:flex-row sm:items-center gap-3 animate-in slide-in-from-top-2">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="p-2 bg-blue-100 rounded-lg shrink-0"><UserGroupIcon className="w-5 h-5 text-blue-600" /></div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-bold text-blue-900">Nuevos suscriptores</h4>
                                <p className="text-xs text-blue-700">Has recibido {newSubscribersCount} {newSubscribersCount === 1 ? 'nueva suscripción' : 'nuevas suscripciones'}.</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <button onClick={() => {
                                localStorage.setItem('dash_dismissed_subscribers', String(newSubscribersCount));
                                setHideSubscribersAlert(newSubscribersCount);
                                document.getElementById('suscripciones-newsletter')?.scrollIntoView({ behavior: 'smooth' });
                            }} className="text-sm font-bold text-blue-600 hover:text-blue-800 transition-colors whitespace-nowrap">Ver suscriptores</button>
                            <button onClick={() => {
                                localStorage.setItem('dash_dismissed_subscribers', String(newSubscribersCount));
                                setHideSubscribersAlert(newSubscribersCount);
                            }} className="p-2 hover:bg-blue-100 rounded-full text-blue-500 hover:text-blue-700 transition-colors shrink-0" title="Cerrar aviso"><XMarkIcon className="h-5 w-5" /></button>
                        </div>
                    </div>
                )}
                {unreadProposals.length > 0 && unreadProposals.length > hideSuggestionsAlert && (
                    <div className="rounded-xl bg-purple-50 p-4 border border-purple-200 shadow-sm flex flex-col sm:flex-row sm:items-center gap-3 animate-in slide-in-from-top-2">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="p-2 bg-purple-100 rounded-lg shrink-0"><EnvelopeIcon className="w-5 h-5 text-purple-600" /></div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-bold text-purple-900">Nuevas sugerencias</h4>
                                <p className="text-xs text-purple-700">Tienes {unreadProposals.length} {unreadProposals.length === 1 ? 'sugerencia pendiente' : 'sugerencias pendientes'} por leer en el buzón.</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <button onClick={() => {
                                localStorage.setItem('dash_dismissed_proposals', String(unreadProposals.length));
                                setHideSuggestionsAlert(unreadProposals.length);
                                document.getElementById('general-proposals')?.scrollIntoView({ behavior: 'smooth' });
                            }} className="text-sm font-bold text-purple-600 hover:text-purple-800 transition-colors whitespace-nowrap">Ver sugerencias</button>
                            <button onClick={() => {
                                localStorage.setItem('dash_dismissed_proposals', String(unreadProposals.length));
                                setHideSuggestionsAlert(unreadProposals.length);
                            }} className="p-2 hover:bg-purple-100 rounded-full text-purple-500 hover:text-purple-700 transition-colors shrink-0"><XMarkIcon className="h-5 w-5" /></button>
                        </div>
                    </div>
                )}
            </div>

            {/* 1. Estado del Contenido */}
            <section className="space-y-4">
                <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                    <BoltIcon className="w-6 h-6 text-yellow-500" />
                    Estado del Contenido
                </h3>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                    <div
                        onClick={() => navigate('/dashboard/content?tab=yoga_article')}
                        className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
                    >
                        <p className="text-xs text-gray-500 font-bold uppercase tracking-widest group-hover:text-forest transition-colors">Artículos</p>
                        <p className="text-3xl font-bold text-forest mt-1">{stats?.articles ?? 0}</p>
                    </div>
                    <div
                        onClick={() => navigate('/dashboard/content?tab=meditation')}
                        className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
                    >
                        <p className="text-xs text-gray-500 font-bold uppercase tracking-widest group-hover:text-forest transition-colors">Meditaciones</p>
                        <p className="text-3xl font-bold text-forest mt-1">{stats?.meditations ?? 0}</p>
                    </div>
                    <div
                        onClick={() => navigate('/dashboard/gallery')}
                        className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
                    >
                        <p className="text-xs text-gray-500 font-bold uppercase tracking-widest group-hover:text-forest transition-colors">Imágenes</p>
                        <p className="text-3xl font-bold text-forest mt-1">{stats?.images ?? 0}</p>
                    </div>
                    <div
                        onClick={() => navigate('/dashboard/schedule')}
                        className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-shadow cursor-pointer group"
                    >
                        <p className="text-xs text-gray-500 font-bold uppercase tracking-widest group-hover:text-forest transition-colors">Clases</p>
                        <p className="text-3xl font-bold text-forest mt-1">{stats?.yoga_classes ?? 0}</p>
                    </div>
                </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                {/* 2. Historial del Sitio */}
                <section className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                            <Bars3CenterLeftIcon className="w-6 h-6 text-gray-400" />
                            Historial del Sitio
                        </h3>
                        <span className="px-3 py-1 bg-gray-100 text-gray-600 text-[10px] font-bold uppercase tracking-wider rounded-full">Reciente</span>
                    </div>
                    <div className="bg-white shadow-sm rounded-2xl p-6 border border-gray-100 h-[380px] flex flex-col">
                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                            {isLoading ? (
                                <div className="space-y-4">
                                    {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-10 bg-gray-50 rounded-lg animate-pulse" />)}
                                </div>
                            ) : activities.length === 0 ? (
                                <p className="text-gray-500 text-center py-10 italic">No hay actividad reciente</p>
                            ) : (
                                <ul className="divide-y divide-gray-50">
                                    {activities.map((activity, index) => (
                                        <li
                                            key={index}
                                            onClick={() => navigateToEdit(activity.type, activity.id)}
                                            className="py-4 flex justify-between items-center group first:pt-0 cursor-pointer hover:bg-gray-50 transition-colors rounded-lg px-2 -mx-2"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-1.5 h-1.5 rounded-full bg-forest shrink-0"></div>
                                                <span className="text-gray-700 text-sm font-medium truncate">{activity.title}</span>
                                            </div>
                                            <span className="text-gray-400 text-[10px] italic shrink-0 ml-4">{formatTimeAgo(activity.timestamp)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        {!isLoading && activities.length >= 5 && (
                            <div className="pt-4 border-t border-gray-50 text-center">
                                <button
                                    onClick={() => setActivitiesLimit(prev => prev === 20 ? 5 : 20)}
                                    className="text-xs font-bold text-forest hover:text-forest-700 transition-colors uppercase tracking-widest"
                                >
                                    {activitiesLimit === 20 ? 'Ver menos' : 'Ver más'}
                                </button>
                            </div>
                        )}
                    </div>
                </section>

                {/* Ranking de Contenido */}
                <section className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                            <EyeIcon className="w-6 h-6 text-blue-500" />
                            Más Visualizados
                        </h3>
                    </div>
                    <div className="bg-white shadow-sm rounded-2xl p-6 border border-gray-100 h-[380px] flex flex-col">
                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                            {rankings.length === 0 ? (
                                <p className="text-gray-500 text-center py-10 italic">Aún no hay visualizaciones</p>
                            ) : (
                                <ul className="divide-y divide-gray-50">
                                    {rankings.map((item, index) => (
                                        <li
                                            key={item.id}
                                            onClick={() => navigateToEdit(item.type, item.id, item.category)}
                                            className="py-4 flex justify-between items-center group first:pt-0 cursor-pointer hover:bg-gray-50 transition-colors rounded-lg px-2 -mx-2"
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div className="w-6 h-6 rounded-full bg-blue-50 flex items-center justify-center text-blue-600 font-bold text-[10px] shrink-0">{index + 1}</div>
                                                <div className="min-w-0">
                                                    <p className="text-gray-700 text-sm font-medium truncate">{item.title}</p>
                                                    <p className="text-[10px] text-gray-400 uppercase tracking-tighter">{item.type === 'article' ? 'Artículo' : 'Meditación'}</p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 bg-gray-50 px-2 py-1 rounded-full text-gray-500 shrink-0">
                                                <EyeIcon className="w-3 h-3" />
                                                <span className="text-[10px] font-bold">{item.view_count || 0}</span>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        {!isLoading && rankings.length >= 5 && (
                            <div className="pt-4 border-t border-gray-50 text-center">
                                <button
                                    onClick={() => setRankingsLimit(prev => prev === 20 ? 5 : 20)}
                                    className="text-xs font-bold text-blue-600 hover:text-blue-800 transition-colors uppercase tracking-widest"
                                >
                                    {rankingsLimit === 20 ? 'Ver menos' : 'Ver más'}
                                </button>
                            </div>
                        )}
                    </div>
                </section>
            </div>


            {/* 4. Actividades en curso (Polls) */}
            <section className="space-y-6">
                <div className="flex items-center justify-between">
                    <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                        <ChatBubbleLeftEllipsisIcon className="w-7 h-7 text-primary-500" />
                        Votaciones Activas
                    </h3>
                    {activeSuggestions.length > 0 && (
                        <span className="px-3 py-1.5 bg-primary-500 text-white text-xs font-bold rounded-full animate-pulse">
                            {activeSuggestions.length} {activeSuggestions.length === 1 ? 'votación activa' : 'votaciones activas'}
                        </span>
                    )}
                </div>

                {isLoadingSuggestions ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 animate-pulse">
                        <div className="h-64 bg-gray-50 rounded-3xl" />
                        <div className="h-64 bg-gray-50 rounded-3xl" />
                    </div>
                ) : activeSuggestions.length === 0 ? (
                    <div className="bg-gray-50 rounded-2xl p-12 text-center border-2 border-dashed border-gray-200">
                        <p className="text-gray-400 italic">No hay votaciones activas actualmente.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                        {activeSuggestions.map((item) => (
                            <div key={item.id} className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden flex flex-col group hover:shadow-xl transition-shadow border-t-8 border-t-primary-500">
                                <div className="p-8 pb-4 relative">
                                    <div className="absolute top-4 right-4 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all">
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                archiveActivePoll(item.id);
                                            }}
                                            className="p-2 text-gray-300 hover:text-amber-600 hover:bg-amber-50 rounded-full transition-all"
                                            title="Archivar votación"
                                        >
                                            <ArchiveBoxIcon className="w-5 h-5" />
                                        </button>
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                deleteActivePoll(item.id);
                                            }}
                                            className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"
                                            title="Borrar votación permanentemente"
                                        >
                                            <TrashIcon className="w-5 h-5" />
                                        </button>
                                    </div>
                                    <h4 className="text-xl font-bold text-gray-900 mb-2 pr-20">{item.title}</h4>
                                    <p className="text-sm text-gray-500 line-clamp-3 italic leading-relaxed">{item.description}</p>
                                </div>

                                <div className="p-8 pt-4 space-y-6">
                                    <div className="space-y-4">
                                        {Object.entries(item.vote_results || {}).filter(([k]) => k !== 'custom').map(([option, count]) => {
                                            const total = Object.values(item.vote_results || {}).reduce((a, b) => a + b, 0);
                                            const pc = total > 0 ? (count / total) * 100 : 0;
                                            return (
                                                <div key={option} className="space-y-1.5">
                                                    <div className="flex justify-between text-xs font-bold uppercase tracking-tight">
                                                        <span className="text-gray-700">{option}</span>
                                                        <span className="text-primary-600">{count} votos ({Math.round(pc)}%)</span>
                                                    </div>
                                                    <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
                                                        <div className="bg-primary-500 h-full transition-all duration-1000" style={{ width: `${pc}%` }} />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <label className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 border border-gray-100 cursor-pointer hover:bg-gray-100/80 transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={Boolean(item.activity_data?.show_proposer_names)}
                                            onChange={(e) => requestShowProposerNames(item, e.target.checked)}
                                            className="mt-0.5 w-5 h-5 rounded border-gray-300 text-primary-600 focus:ring-primary-500 cursor-pointer"
                                        />
                                        <span className="text-sm font-semibold text-gray-800 cursor-pointer">
                                            Mostrar nombres en la web pública
                                            <span className="block text-xs font-medium text-gray-500 mt-0.5">
                                                Si está desactivado, el público solo ve propuestas y votos, sin nombres.
                                            </span>
                                        </span>
                                    </label>

                                    {item.user_comments && item.user_comments.length > 0 && (
                                        <button
                                            onClick={() => {
                                                setSelectedPoll(item);
                                                setShowPollComments(true);
                                            }}
                                            className="w-full py-3 bg-primary-50 text-primary-700 rounded-xl font-bold text-sm hover:bg-primary-100 transition-colors flex items-center justify-center gap-2"
                                        >
                                            <ChatBubbleLeftEllipsisIcon className="w-5 h-5" />
                                            Ver {item.user_comments.reduce((acc, curr) => acc + (curr.votes || 1), 0)} Comentarios/Propuestas
                                        </button>
                                    )}

                                    <a
                                        href={activityPublicPath(item)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="w-full py-3 bg-white border border-gray-200 text-blue-600 rounded-xl font-bold text-sm hover:bg-blue-50 hover:border-blue-200 transition-colors flex items-center justify-center gap-2"
                                    >
                                        <EyeIcon className="w-5 h-5" />
                                        Ver en la web
                                    </a>
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {!isLoadingSuggestions && archivedSuggestions.length > 0 && (
                    <Disclosure as="div" className="rounded-2xl border border-gray-200 bg-gray-50/80 overflow-hidden">
                        {({ open }) => (
                            <>
                                <Disclosure.Button className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-gray-100/80 transition-colors">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <ArchiveBoxIcon className="w-6 h-6 text-amber-600 shrink-0" />
                                        <div className="min-w-0">
                                            <h4 className="text-base sm:text-lg font-bold text-gray-900">
                                                Archivo de votaciones
                                            </h4>
                                            <p className="text-xs text-gray-500">
                                                Guardadas para consulta; no aparecen como activas ni en la web pública.
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="px-2.5 py-1 bg-amber-100 text-amber-800 text-xs font-bold rounded-full">
                                            {archivedSuggestions.length}
                                        </span>
                                        <ChevronDownIcon
                                            className={`w-5 h-5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
                                        />
                                    </div>
                                </Disclosure.Button>
                                <Disclosure.Panel className="px-4 sm:px-6 pb-6 space-y-4 border-t border-gray-200/80">
                                    {archivedSuggestions.map((item) => {
                                        const totalVotes = Object.values(item.vote_results || {}).reduce((a, b) => a + b, 0);
                                        return (
                                            <div
                                                key={item.id}
                                                className="mt-4 bg-white rounded-2xl border border-gray-100 p-5 sm:p-6 shadow-sm"
                                            >
                                                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2 mb-1">
                                                            <h5 className="text-lg font-bold text-gray-900">{item.title}</h5>
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-100">
                                                                Archivada
                                                            </span>
                                                        </div>
                                                        {item.description && (
                                                            <p className="text-sm text-gray-500 line-clamp-2 italic">
                                                                {item.description}
                                                            </p>
                                                        )}
                                                        <p className="mt-2 text-xs font-semibold text-gray-400">
                                                            {totalVotes} {totalVotes === 1 ? 'voto' : 'votos'} en total
                                                            {item.user_comments && item.user_comments.length > 0
                                                                ? ` · ${item.user_comments.length} propuestas`
                                                                : ''}
                                                        </p>
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                        {item.user_comments && item.user_comments.length > 0 && (
                                                            <button
                                                                onClick={() => {
                                                                    setSelectedPoll(item);
                                                                    setShowPollComments(true);
                                                                }}
                                                                className="px-3 py-2 rounded-xl text-xs font-bold bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors flex items-center gap-1.5"
                                                            >
                                                                <EyeIcon className="w-4 h-4" />
                                                                Consultar
                                                            </button>
                                                        )}
                                                        <button
                                                            onClick={() => restoreArchivedPoll(item.id)}
                                                            className="px-3 py-2 rounded-xl text-xs font-bold bg-primary-50 text-primary-700 hover:bg-primary-100 transition-colors flex items-center gap-1.5"
                                                        >
                                                            <ArrowPathIcon className="w-4 h-4" />
                                                            Restaurar
                                                        </button>
                                                        <button
                                                            onClick={() => deleteActivePoll(item.id)}
                                                            className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1.5"
                                                        >
                                                            <TrashIcon className="w-4 h-4" />
                                                            Borrar
                                                        </button>
                                                    </div>
                                                </div>

                                                {Object.keys(item.vote_results || {}).filter((k) => k !== 'custom').length > 0 && (
                                                    <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                        {Object.entries(item.vote_results || {})
                                                            .filter(([k]) => k !== 'custom')
                                                            .map(([option, count]) => {
                                                                const pc = totalVotes > 0 ? (count / totalVotes) * 100 : 0;
                                                                return (
                                                                    <div key={option} className="space-y-1">
                                                                        <div className="flex justify-between text-[11px] font-bold uppercase tracking-tight">
                                                                            <span className="text-gray-600 truncate pr-2">{option}</span>
                                                                            <span className="text-amber-700 shrink-0">
                                                                                {count} ({Math.round(pc)}%)
                                                                            </span>
                                                                        </div>
                                                                        <div className="w-full bg-gray-100 rounded-full h-1.5 overflow-hidden">
                                                                            <div
                                                                                className="bg-amber-500 h-full"
                                                                                style={{ width: `${pc}%` }}
                                                                            />
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </Disclosure.Panel>
                            </>
                        )}
                    </Disclosure>
                )}
            </section>

            {/* 5. Propuestas Nuevas Generales */}
            <section id="general-proposals" className="space-y-6 bg-gradient-to-br from-primary-50/30 to-white p-8 rounded-[40px] border border-primary-100">
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                            <MegaphoneIcon className="w-7 h-7 text-primary-500" />
                            Buzón de Sugerencias
                        </h3>
                        <p className="text-sm text-gray-500 mt-1">Nuevas ideas enviadas por los usuarios desde la web.</p>
                    </div>
                    {unreadProposals.length > 0 && (
                        <div className="bg-primary-500 text-white px-3 py-1.5 rounded-full text-xs font-bold animate-pulse">
                            {unreadProposals.length} por leer
                        </div>
                    )}
                </div>

                {generalProposals.length === 0 ? (
                    <div className="text-center py-10">
                        <EnvelopeIcon className="w-12 h-12 mx-auto text-gray-200 mb-2" />
                        <p className="text-gray-400 italic">No hay propuestas pendientes.</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 overflow-y-auto max-h-[600px] px-2 py-2 flex-1 items-start content-start">
                        {generalProposals.map((proposal, idx) => (
                            <div key={proposal.id} className={`bg-white rounded-3xl p-6 border overflow-hidden ${proposal.status === 'pending' ? 'border-primary-300 shadow-md bg-primary-50/20' : 'border-primary-100 shadow-sm'} hover:shadow-xl transition-all group relative min-h-[160px] flex flex-col`}>
                                <div className={`absolute top-0 left-0 w-1.5 h-full ${proposal.status === 'pending' ? 'bg-primary-500' : 'bg-gray-200'}`} />
                                <div className="flex flex-col h-full">
                                    <div className="flex justify-between items-start mb-4">
                                        <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-md ${proposal.status === 'pending' ? 'text-primary-600 bg-primary-50' : 'text-gray-500 bg-gray-100'}`}>
                                            Propuesta #{idx + 1}
                                        </span>
                                        <span className="text-[10px] text-gray-400 font-bold">{formatTimeAgo(proposal.date)}</span>
                                    </div>
                                    <button
                                        onClick={async () => {
                                            if (proposal.status === 'pending') {
                                                const token = sessionStorage.getItem('access_token');
                                                try {
                                                    const res = await fetch(`${API_BASE_URL}/api/suggestions/general-proposals/${proposal.id}/status`, {
                                                        method: 'PUT',
                                                        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                                                        body: JSON.stringify({ status: 'reviewed' })
                                                    });
                                                    if (res.ok) {
                                                        setGeneralProposals(prev => prev.map(p => p.id === proposal.id ? { ...p, status: 'reviewed' } : p));
                                                        setHideSuggestionsAlert(prev => {
                                                            const newValue = Math.max(0, prev - 1);
                                                            localStorage.setItem('dash_dismissed_proposals', String(newValue));
                                                            return newValue;
                                                        });
                                                    }
                                                } catch {
                                                    // Network error — don't update local state so it stays pending
                                                }
                                            }
                                            setSelectedComment({
                                                id: proposal.id,
                                                text: proposal.text,
                                                comments: proposal.comments,
                                                option: 'Propuesta General',
                                                date: proposal.date,
                                                contact_name: proposal.contact_name,
                                                contact: proposal.contact,
                                            });
                                            setShowCommentModal(true);
                                        }}
                                        className="text-left group-hover:text-primary-700 transition-colors flex-grow"
                                    >
                                        <p className="text-gray-800 font-semibold leading-relaxed line-clamp-4 italic">"{proposal.text}"</p>
                                        {(proposal.contact_name || proposal.contact) && (
                                            <p className="mt-2 text-xs text-primary-700 font-medium line-clamp-1">
                                                {[proposal.contact_name, proposal.contact].filter(Boolean).join(' · ')}
                                            </p>
                                        )}
                                        {proposal.comments && (
                                            <p className="mt-2 text-xs text-gray-500 line-clamp-2">💬 {proposal.comments}</p>
                                        )}
                                    </button>
                                    <div className="mt-6 pt-4 border-t border-gray-50">
                                        {confirmShareId === proposal.id ? (
                                            <div className="flex flex-col gap-3 w-full">
                                                <span className="text-xs text-gray-500 text-center sm:text-left font-medium">¿Publicar como votación pública?</span>
                                                <label className="flex items-center gap-2 text-xs text-gray-600 font-medium cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={shareNotifySubscribers}
                                                        onChange={(e) => setShareNotifySubscribers(e.target.checked)}
                                                        className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                                                    />
                                                    Notificar por email a suscriptores
                                                </label>
                                                <div className="flex gap-2">
                                                    <button onClick={() => shareGeneralProposal(proposal.id)} className="flex-1 sm:flex-none px-3 py-2 text-xs font-bold bg-primary-500 text-white rounded-xl hover:bg-primary-600 transition-all">Sí, compartir</button>
                                                    <button onClick={() => { setConfirmShareId(null); setShareNotifySubscribers(false); }} className="flex-1 sm:flex-none px-3 py-2 text-xs font-bold bg-gray-100 text-gray-600 rounded-xl hover:bg-gray-200 transition-all">Cancelar</button>
                                                </div>
                                            </div>
                                        ) : confirmDeleteId === proposal.id ? (
                                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full">
                                                <span className="text-xs text-gray-500 sm:flex-grow text-center sm:text-left font-medium">¿Eliminar esta propuesta?</span>
                                                <div className="flex gap-2">
                                                    <button onClick={() => deleteGeneralProposal(proposal.id)} className="flex-1 sm:flex-none px-3 py-2 text-xs font-bold bg-red-500 text-white rounded-xl hover:bg-red-600 transition-all">Eliminar</button>
                                                    <button onClick={() => setConfirmDeleteId(null)} className="flex-1 sm:flex-none px-3 py-2 text-xs font-bold bg-gray-100 text-gray-600 rounded-xl hover:bg-gray-200 transition-all">Cancelar</button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex justify-between items-center">
                                                <button
                                                    onClick={() => { setShareNotifySubscribers(false); setConfirmShareId(proposal.id); }}
                                                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-primary-600 hover:text-white hover:bg-primary-500 rounded-full border border-primary-200 hover:border-primary-500 transition-all"
                                                    title="Compartir como votación pública"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3.5 h-3.5">
                                                        <path d="M13 4.5a2.5 2.5 0 1 1 .702 1.737L6.97 9.604a2.518 2.518 0 0 1 0 .792l6.733 3.367a2.5 2.5 0 1 1-.671 1.341l-6.733-3.367a2.5 2.5 0 1 1 0-3.474l6.733-3.366A2.52 2.52 0 0 1 13 4.5Z" />
                                                    </svg>
                                                    Compartir
                                                </button>
                                                <button
                                                    onClick={() => setConfirmDeleteId(proposal.id)}
                                                    className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"
                                                    title="Descartar propuesta"
                                                >
                                                    <TrashIcon className="w-5 h-5" />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            {/* 6. Suscripciones y Newsletter */}
            <section id="suscripciones-newsletter" className="space-y-6 scroll-mt-24">
                <div className="flex items-center justify-between">
                    <div>
                        <h3 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                            <EnvelopeIcon className="w-7 h-7 text-bark" />
                            Suscripciones Newsletter
                        </h3>
                    </div>
                    <div className="bg-bark text-white px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-2">
                        <UserGroupIcon className="w-4 h-4" />
                        {subscriptions.filter(s => s.is_confirmed).length} confirmados / {subscriptions.length} total
                    </div>
                </div>

                <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
                    <Disclosure>
                        {({ open }) => (
                            <>
                                <Disclosure.Button
                                    onClick={() => {
                                        if (!open) {
                                            // Al abrir, marcamos como leídos (reseteamos el contador)
                                            // Usamos un pequeño margen para evitar que fluctuaciones de milisegundos marquen a los actuales como nuevos
                                            const now = new Date();
                                            let maxTime = now.getTime();

                                            if (subscriptions.length > 0) {
                                                const subTimes = subscriptions
                                                    .map(s => {
                                                        const t = new Date(s.created_at).getTime();
                                                        return isNaN(t) ? 0 : t;
                                                    })
                                                    .filter(t => t > 0);

                                                if (subTimes.length > 0) {
                                                    // Guardamos el máximo tiempo encontrado + 1 segundo
                                                    maxTime = Math.max(...subTimes) + 1000;
                                                }
                                            }

                                            // Si por algún motivo maxTime es del futuro lejano o inválido, usamos el tiempo actual
                                            if (isNaN(maxTime) || maxTime > now.getTime() + 86400000) {
                                                maxTime = now.getTime();
                                            }

                                            const nowStr = new Date(maxTime).toISOString();
                                            localStorage.setItem('dash_last_sub_view', nowStr);
                                            localStorage.setItem('dash_dismissed_subscribers', '0'); // Reset alert threshold
                                            setLastSubViewTime(nowStr);
                                            setHideSubscribersAlert(0);
                                        }
                                    }}
                                    className="flex w-full justify-between bg-gray-50/50 px-8 py-6 text-left text-sm font-bold text-gray-900 hover:bg-gray-100 transition-all border-b border-transparent hover:border-gray-100"
                                >
                                    <div className="flex items-center gap-3">
                                        <Bars3CenterLeftIcon className="w-5 h-5 text-gray-400" />
                                        <span>Ver lista completa de suscriptores</span>
                                    </div>
                                    <ChevronDownIcon className={`${open ? 'rotate-180 transform' : ''} h-5 w-5 text-gray-500 transition-transform`} />
                                </Disclosure.Button>
                                <Disclosure.Panel className="px-8 pb-8 pt-4">
                                    <div className="mb-6 flex justify-between items-center bg-white rounded-2xl border border-gray-100 p-2 shadow-sm">
                                        <div className="relative flex-grow max-w-sm">
                                            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                                                <MagnifyingGlassIcon className="h-5 w-5 text-gray-400" aria-hidden="true" />
                                            </div>
                                            <input
                                                type="text"
                                                name="search"
                                                id="search"
                                                className="block w-full rounded-xl border-0 py-2.5 pl-10 text-gray-900 ring-0 placeholder:text-gray-400 focus:ring-0 sm:text-sm sm:leading-6"
                                                placeholder="Buscar suscriptor..."
                                                value={subscriberSearch}
                                                onChange={(e) => setSubscriberSearch(e.target.value)}
                                            />
                                        </div>
                                        {selectedSubscribers.size > 0 && (
                                            <div className="flex gap-2 shrink-0 animate-fade-in">
                                                <button
                                                    onClick={() => setShowEmailModal(true)}
                                                    className="px-4 py-2 bg-primary-100 text-primary-700 hover:bg-primary-200 text-sm font-bold rounded-xl flex items-center gap-2 transition-colors"
                                                >
                                                    <EnvelopeIcon className="w-4 h-4" />
                                                    Enviar Email ({selectedSubscribers.size})
                                                </button>
                                                <button
                                                    onClick={handleBulkDelete}
                                                    disabled={isDeletingSubs}
                                                    className="px-4 py-2 bg-red-100 text-red-700 hover:bg-red-200 text-sm font-bold rounded-xl flex items-center gap-2 transition-colors"
                                                >
                                                    <TrashIcon className="w-4 h-4" />
                                                    {isDeletingSubs ? 'Eliminando...' : `Eliminar (${selectedSubscribers.size})`}
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {filteredSubscriptions.length === 0 ? (
                                        <p className="text-center py-10 text-sm text-gray-400 italic">No se encontraron suscriptores.</p>
                                    ) : (
                                        <div className="overflow-x-auto overflow-y-auto max-h-[500px] border border-gray-100 rounded-xl">
                                            <table className="min-w-full divide-y divide-gray-100">
                                                <thead className="bg-gray-50/80 sticky top-0 z-10">
                                                    <tr>
                                                        <th className="px-4 py-3 text-left w-12">
                                                            <input
                                                                type="checkbox"
                                                                className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                                                                checked={selectedSubscribers.size > 0 && selectedSubscribers.size === filteredSubscriptions.length}
                                                                onChange={handleSelectAll}
                                                            />
                                                        </th>
                                                        <th className="px-4 py-3 text-left text-[10px] font-black uppercase text-gray-400">Suscriptor</th>
                                                        <th className="px-4 py-3 text-left text-[10px] font-black uppercase text-gray-400">Estado</th>
                                                        <th className="px-4 py-3 text-left text-[10px] font-black uppercase text-gray-400">Idioma</th>
                                                        <th className="px-4 py-3 text-left text-[10px] font-black uppercase text-gray-400">Fecha</th>
                                                        <th className="px-4 py-3 text-right text-[10px] font-black uppercase text-gray-400">Acciones</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-50 bg-white relative">
                                                    {sortedSubscriptions.map((sub) => {
                                                        const isNew = new Date(sub.created_at) > new Date(lastSubViewTime);
                                                        return (
                                                            <tr key={sub.id} className={`hover:bg-gray-50/50 group ${isNew ? 'bg-blue-50/20' : ''}`}>
                                                                <td className="px-4 py-4">
                                                                    <input
                                                                        type="checkbox"
                                                                        className="rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                                                                        checked={selectedSubscribers.has(sub.email)}
                                                                        onChange={() => handleSelectSubscriber(sub.email)}
                                                                    />
                                                                </td>
                                                                <td className="px-4 py-4">
                                                                    <div className="flex items-center gap-2">
                                                                        <div className="flex flex-col">
                                                                            <span className={`text-sm text-gray-900 ${isNew ? 'font-black' : 'font-bold'}`}>{sub.email}</span>
                                                                            <span className={`text-xs ${isNew ? 'text-gray-700 font-bold' : 'text-gray-500'}`}>{sub.first_name || 'Sin nombre'}</span>
                                                                        </div>
                                                                        {isNew && (
                                                                            <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 text-[8px] font-black uppercase rounded">Nuevo</span>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-4 text-xs font-bold">
                                                                    {sub.is_confirmed ? (
                                                                        <span className="text-green-600 flex items-center gap-1">
                                                                            <CheckCircleIcon className="w-4 h-4" />
                                                                            Confirmado
                                                                        </span>
                                                                    ) : (
                                                                        <span className="text-red-500 flex items-center gap-1 italic opacity-70">
                                                                            <XMarkIcon className="w-4 h-4" />
                                                                            Sin Confirmar
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td className="px-4 py-4">
                                                                    <span className="px-2 py-1 bg-gray-100 text-[10px] font-bold rounded-md uppercase">{sub.language}</span>
                                                                </td>
                                                                <td className="px-4 py-4 text-xs text-gray-400">
                                                                    {new Date(sub.created_at).toLocaleDateString()}
                                                                </td>
                                                                <td className="px-4 py-4 text-right">
                                                                    <button
                                                                        onClick={() => {
                                                                            setConfirmAction({
                                                                                title: 'Eliminar Suscripción',
                                                                                message: `¿Estás seguro de que quieres dar de baja a ${sub.email}?`,
                                                                                confirmText: 'Sí, eliminar',
                                                                                type: 'danger',
                                                                                onConfirm: () => {
                                                                                    deleteSubscription(sub.email);
                                                                                    setConfirmAction(null);
                                                                                }
                                                                            });
                                                                        }}
                                                                        className="p-2 text-gray-200 hover:text-red-500 hover:bg-red-50 rounded-full transition-all"
                                                                        title="Dar de baja"
                                                                    >
                                                                        <TrashIcon className="w-5 h-5" />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </Disclosure.Panel>
                            </>
                        )}
                    </Disclosure>
                </div>
            </section>

            {/* Modal de Comentario Expandido */}
            <Transition.Root show={showCommentModal} as={React.Fragment}>
                <Dialog as="div" className="relative z-[100]" onClose={setShowCommentModal}>
                    <Transition.Child
                        as="div"
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity" />
                    </Transition.Child>

                    <div className="fixed inset-0 z-10 overflow-y-auto">
                        <div className="flex min-h-full items-center justify-center p-4 text-center sm:p-0">
                            <Transition.Child
                                as="div"
                                enter="ease-out duration-300"
                                enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                                enterTo="opacity-100 translate-y-0 sm:scale-100"
                                leave="ease-in duration-200"
                                leaveFrom="opacity-100 translate-y-0 sm:scale-100"
                                leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                            >
                                <Dialog.Panel className="relative transform overflow-hidden rounded-[40px] bg-white text-left shadow-2xl transition-all sm:my-8 w-full max-w-lg border border-gray-100">
                                    <div className="p-10">
                                        <div className="flex justify-between items-start mb-8">
                                            <span className="px-4 py-1.5 bg-primary-100 text-primary-700 text-[10px] font-black uppercase tracking-widest rounded-full">
                                                {selectedComment?.option}
                                            </span>
                                            <button onClick={() => setShowCommentModal(false)} className="p-2 hover:bg-gray-100 rounded-full text-gray-400 transition-colors">
                                                <XMarkIcon className="h-6 w-6" />
                                            </button>
                                        </div>

                                        <div className="space-y-8">
                                            <div className="text-center">
                                                <p className="text-gray-900 text-2xl leading-relaxed italic font-medium">
                                                    "{selectedComment?.text}"
                                                </p>
                                            </div>

                                            {selectedComment?.comments && (
                                                <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
                                                    <p className="text-[10px] text-gray-400 uppercase font-black tracking-widest mb-3">Información Adicional / Comentarios</p>
                                                    <p className="text-gray-700 text-sm leading-relaxed">
                                                        {selectedComment.comments}
                                                    </p>
                                                </div>
                                            )}

                                            {(selectedComment?.contact_name || selectedComment?.contact) && (
                                                <div className="bg-primary-50/60 rounded-2xl p-6 border border-primary-100 text-left">
                                                    <p className="text-[10px] text-primary-600 uppercase font-black tracking-widest mb-3">Contacto</p>
                                                    {selectedComment.contact_name && (
                                                        <p className="text-gray-800 text-sm font-semibold">{selectedComment.contact_name}</p>
                                                    )}
                                                    {selectedComment.contact && (
                                                        <p className="text-gray-600 text-sm mt-1">{selectedComment.contact}</p>
                                                    )}
                                                </div>
                                            )}

                                            <div className="pt-6 border-t border-gray-100 text-center">
                                                <p className="text-[10px] text-gray-400 uppercase font-bold tracking-widest">Fecha de Envío</p>
                                                <p className="text-sm text-gray-600 font-semibold">
                                                    {selectedComment?.date ? new Date(selectedComment.date).toLocaleString('es-ES') : ''}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="p-8 bg-gray-50 flex justify-center">
                                        <div className="flex gap-4">
                                            {selectedComment?.id && selectedComment.option === 'Propuesta General' && (
                                                <button
                                                    onClick={() => selectedComment.id && shareGeneralProposal(selectedComment.id)}
                                                    className="px-6 py-3 bg-primary-600 text-white text-sm font-black uppercase tracking-widest rounded-full hover:bg-primary-700 transition-all shadow-lg"
                                                >
                                                    Compartir Sugerencia
                                                </button>
                                            )}
                                            <button
                                                onClick={() => setShowCommentModal(false)}
                                                className="px-8 py-3 bg-gray-900 text-white text-sm font-black uppercase tracking-widest rounded-full hover:bg-black transition-all shadow-xl"
                                            >
                                                Cerrar Ventana
                                            </button>
                                        </div>
                                    </div>
                                </Dialog.Panel>
                            </Transition.Child>
                        </div>
                    </div>
                </Dialog>
            </Transition.Root>

            {/* Modal de Todos los Comentarios de una Votación */}
            <Transition.Root show={showPollComments} as={React.Fragment}>
                <Dialog as="div" className="relative z-[100]" onClose={setShowPollComments}>
                    <Transition.Child
                        as="div"
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity" />
                    </Transition.Child>

                    <div className="fixed inset-0 z-10 overflow-y-auto">
                        <div className="flex min-h-full items-center justify-center p-3 sm:p-6">
                            <Transition.Child
                                as="div"
                                className="w-[min(98vw,96rem)] max-w-[96rem]"
                                enter="ease-out duration-300"
                                enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                                enterTo="opacity-100 translate-y-0 sm:scale-100"
                                leave="ease-in duration-200"
                                leaveFrom="opacity-100 translate-y-0 sm:scale-100"
                                leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                            >
                                <Dialog.Panel
                                    className="relative transform overflow-hidden rounded-[32px] bg-white text-left shadow-2xl transition-all w-full min-w-0 border border-gray-100 flex flex-col max-h-[94vh]"
                                    style={{ width: 'min(98vw, 96rem)', maxWidth: '96rem' }}
                                >
                                    <div className="px-6 sm:px-10 py-6 border-b border-gray-100 shrink-0 space-y-4">
                                        <div className="flex justify-between items-start gap-4">
                                            <div>
                                                <h3 className="text-2xl font-black text-gray-900 mb-1">Comentarios y Propuestas</h3>
                                                <p className="text-gray-500 italic text-sm">{selectedPoll?.title}</p>
                                            </div>
                                            <button
                                                onClick={() => {
                                                    cancelEditPollProposal();
                                                    setShowPollComments(false);
                                                }}
                                                className="p-2 hover:bg-gray-100 rounded-full text-gray-400 transition-colors shrink-0"
                                            >
                                                <XMarkIcon className="h-6 w-6" />
                                            </button>
                                        </div>
                                        {selectedPoll && (
                                            <label className="flex items-start gap-3 p-3 rounded-2xl bg-primary-50/60 border border-primary-100 cursor-pointer hover:bg-primary-50 transition-colors">
                                                <input
                                                    type="checkbox"
                                                    checked={Boolean(selectedPoll.activity_data?.show_proposer_names)}
                                                    onChange={(e) => requestShowProposerNames(selectedPoll, e.target.checked)}
                                                    className="mt-0.5 w-5 h-5 rounded border-gray-300 text-primary-600 focus:ring-primary-500 cursor-pointer"
                                                />
                                                <span className="text-sm font-semibold text-gray-800 cursor-pointer">
                                                    Mostrar nombres en la web pública
                                                    <span className="block text-xs font-medium text-gray-500 mt-0.5">
                                                        Si está desactivado, el resto de usuarios solo ve propuestas y votos, sin nombres.
                                                    </span>
                                                </span>
                                            </label>
                                        )}
                                    </div>

                                    <div className="px-6 sm:px-10 py-6 overflow-y-auto custom-scrollbar flex-1">
                                        {selectedPoll?.user_comments && selectedPoll.user_comments.length > 0 ? (
                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                            {selectedPoll.user_comments.map((comment, idx) => {
                                                const key = pollProposalKey(comment);
                                                const isEditing = editingPollProposalKey === key;
                                                return (
                                                <div key={idx} className="bg-gray-50 rounded-2xl p-5 sm:p-6 border border-gray-100 relative flex flex-col">
                                                    <div className="flex justify-between items-start mb-3 gap-2">
                                                        <span className={`px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-full ${comment.option === 'custom' ? 'bg-primary-100 text-primary-700' : 'bg-gray-200 text-gray-600'}`}>
                                                            {comment.option === 'custom' ? 'Propuesta Pública' : comment.option}
                                                        </span>
                                                        <span className="text-[10px] text-gray-400 font-bold whitespace-nowrap">
                                                            {new Date(comment.date).toLocaleDateString('es-ES')}
                                                        </span>
                                                    </div>
                                                    {isEditing ? (
                                                        <textarea
                                                            value={editingPollProposalText}
                                                            onChange={(e) => setEditingPollProposalText(e.target.value)}
                                                            rows={3}
                                                            className="w-full rounded-xl border border-primary-200 bg-white px-4 py-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary-200"
                                                        />
                                                    ) : (
                                                        <p className="text-gray-800 text-base leading-relaxed mb-2">"{comment.text}"</p>
                                                    )}
                                                    {(comment.votes || 0) > 0 && (
                                                        <div className="mt-3 flex items-center gap-1.5">
                                                            <UserGroupIcon className="w-4 h-4 text-primary-500" />
                                                            <span className="text-xs font-bold text-primary-600">
                                                                {comment.votes} {(comment.votes || 0) === 1 ? 'voto' : 'votos'} en total
                                                            </span>
                                                        </div>
                                                    )}
                                                    <div className="mt-3 border-t border-gray-100 pt-3 space-y-1.5">
                                                        <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                                                            Participantes
                                                        </p>
                                                        {comment.supporters && comment.supporters.length > 0 ? (
                                                            <ul className="space-y-1.5">
                                                                {comment.supporters.map((supporter, sIdx) => (
                                                                    <li key={sIdx} className="text-sm text-gray-700">
                                                                        <span className="font-semibold text-gray-900">
                                                                            {supporter.name || 'Sin nombre'}
                                                                        </span>
                                                                        {supporter.contact ? (
                                                                            <span className="text-gray-500"> · {supporter.contact}</span>
                                                                        ) : null}
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        ) : (comment.contact_name || comment.contact) ? (
                                                            <p className="text-sm text-gray-700">
                                                                <span className="font-semibold text-gray-900">
                                                                    {comment.contact_name || 'Sin nombre'}
                                                                </span>
                                                                {comment.contact ? (
                                                                    <span className="text-gray-500"> · {comment.contact}</span>
                                                                ) : null}
                                                            </p>
                                                        ) : (
                                                            <p className="text-xs text-gray-400 italic">Sin datos de contacto registrados</p>
                                                        )}
                                                    </div>
                                                    <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap justify-end gap-2">
                                                        {isEditing ? (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={isSavingPollProposal}
                                                                    onClick={cancelEditPollProposal}
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-gray-600 hover:bg-white rounded-full border border-gray-200 transition-all disabled:opacity-50"
                                                                >
                                                                    Cancelar
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={isSavingPollProposal || !editingPollProposalText.trim()}
                                                                    onClick={() => savePollProposal(comment)}
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-full transition-all disabled:opacity-50"
                                                                >
                                                                    {isSavingPollProposal ? 'Guardando...' : 'Guardar'}
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                {comment.option === 'custom' && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => startEditPollProposal(comment)}
                                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-primary-700 hover:bg-primary-50 rounded-full border border-primary-100 transition-all"
                                                                    >
                                                                        <PencilIcon className="w-3.5 h-3.5" />
                                                                        Editar
                                                                    </button>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    onClick={() => deletePollProposal(comment)}
                                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 rounded-full border border-red-100 transition-all"
                                                                >
                                                                    <TrashIcon className="w-3.5 h-3.5" />
                                                                    Eliminar
                                                                </button>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                                );
                                            })}
                                            </div>
                                        ) : (
                                            <div className="text-center py-10">
                                                <p className="text-gray-400 italic">No hay comentarios registrados para esta votación.</p>
                                            </div>
                                        )}
                                    </div>

                                    <div className="p-6 bg-gray-50 flex justify-center shrink-0 border-t border-gray-100">
                                        <button
                                            onClick={() => {
                                                cancelEditPollProposal();
                                                setShowPollComments(false);
                                            }}
                                            className="px-8 py-3 bg-gray-900 text-white text-sm font-black uppercase tracking-widest rounded-full hover:bg-black transition-all shadow-xl"
                                        >
                                            Cerrar Ventana
                                        </button>
                                    </div>
                                </Dialog.Panel>
                            </Transition.Child>
                        </div>
                    </div>
                </Dialog>
            </Transition.Root>

            <EmailSubsModal
                isOpen={showEmailModal}
                onClose={() => setShowEmailModal(false)}
                onSend={handleSendBulkEmail}
                selectedCount={selectedSubscribers.size}
                isSending={isSendingEmail}
            />

            <ConfirmModal
                isOpen={!!confirmAction}
                onClose={() => setConfirmAction(null)}
                onConfirm={confirmAction?.onConfirm || (() => { })}
                title={confirmAction?.title || ''}
                message={confirmAction?.message || ''}
                confirmText={confirmAction?.confirmText}
                type={confirmAction?.type}
                zIndex="z-[120]"
            />
        </div>
    );
}
