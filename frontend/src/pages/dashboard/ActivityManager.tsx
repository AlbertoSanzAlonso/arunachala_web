import React, { useState, useEffect, useCallback, useRef, Fragment } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PlusIcon, PencilIcon, TrashIcon, PhotoIcon, SparklesIcon, ChatBubbleLeftRightIcon, XMarkIcon, EyeIcon, EnvelopeIcon, ArchiveBoxIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import { Dialog, Transition } from '@headlessui/react';
import { API_BASE_URL } from '../../config';
import ToastNotification, { Toast } from '../../components/ui/ToastNotification';
import PageLoader from '../../components/ui/PageLoader';
import CropModal from '../../components/ui/modals/CropModal';
import ConfirmModal from '../../components/ui/modals/ConfirmModal';
import { activityPublicPath } from '../../utils/activityPaths';
import { PRICE_PERIOD_OPTIONS } from '../../utils/priceUtils';

interface Activity {
    id: number;
    title: string;
    description: string | null;
    type: string;
    start_date: string | null;
    end_date: string | null;
    location: string | null;
    price: string | null;
    price_period: string | null;
    image_url: string | null;
    is_active: boolean;
    created_at: string;
    slug?: string | null;
    activity_data?: any;
    vote_results?: Record<string, number>;
    user_comments?: {
        id?: number;
        text: string;
        option: string;
        date: string;
        votes?: number;
        contact_name?: string | null;
        contact?: string | null;
        supporters?: { name?: string | null; contact?: string | null; id?: number }[];
        suggestion_ids?: number[];
    }[];
}

const API_URL = API_BASE_URL;

/** Convert API ISO datetime to value for <input type="datetime-local"> (local timezone). */
const toDateTimeLocalValue = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** datetime-local (hora local del admin) → ISO UTC para el API. */
const fromDateTimeLocalValue = (localValue: string): string => {
    const d = new Date(localValue);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString();
};

// --- Sub-components (Moved outside to keep focus and simplify) ---

const AVAILABLE_ICONS = [
    '✨', '🧘', '🧘‍♂️', '🧘‍♀️', '🏔️', '🎓', '🌿', '🐣', '💆', '💆‍♂️', '💆‍♀️',
    '🎶', '📢', '🕉️', '🙏', '💡', '🌸', '🌺', '🍃', '🌙', '☀️', '⭐', '🔮',
    '🎨', '📚', '🍵', '🍶', '🕯️', '🦋', '🌈', '💫', '🌻', '🧠', '❤️', '🌊'
];

const PollOptionsEditor = ({ options, setOptions, allowCustom, setAllowCustom, customFieldLabel, setCustomFieldLabel, allowMultiple, setAllowMultiple, showProposerNames, setShowProposerNames }: { options: any[], setOptions: (o: any[]) => void, allowCustom: boolean, setAllowCustom: (a: boolean) => void, customFieldLabel: string, setCustomFieldLabel: (l: string) => void, allowMultiple: boolean, setAllowMultiple: (m: boolean) => void, showProposerNames: boolean, setShowProposerNames: (v: boolean) => void }) => {
    const [newOption, setNewOption] = useState('');
    const [showIconPicker, setShowIconPicker] = useState<number | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const optionRefs = useRef<(HTMLInputElement | null)[]>([]);

    const addOption = () => {
        if (newOption.trim()) {
            setOptions([...options, { text: newOption.trim(), icon: '✨' }]);
            setNewOption('');
            setTimeout(() => inputRef.current?.focus(), 20);
        }
    };

    const updateOption = (idx: number, text: string) => {
        const n = [...options];
        n[idx].text = text;
        setOptions(n);
    };

    const updateIcon = (idx: number, icon: string) => {
        const n = [...options];
        n[idx].icon = icon;
        setOptions(n);
        setShowIconPicker(null);
    };

    const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (idx < options.length - 1) {
                optionRefs.current[idx + 1]?.focus();
            } else {
                inputRef.current?.focus();
            }
        }
    };

    return (
        <div className="bg-gray-50 p-5 rounded-2xl border border-gray-200">
            <h4 className="text-xs font-bold text-gray-400 mb-4 uppercase tracking-widest flex justify-between items-center">
                <span>Opciones de Votación</span>
                <span className="text-[9px] font-normal lowercase tracking-normal">Pulsa enter para siguiente</span>
            </h4>
            <div className="space-y-2.5 mb-5">
                {options.map((o, idx) => (
                    <div key={idx} className="flex gap-2 items-center group">
                        {/* Icon Selector */}
                        <div className="relative">
                            <button
                                type="button"
                                onClick={() => setShowIconPicker(showIconPicker === idx ? null : idx)}
                                className="w-12 h-12 flex items-center justify-center text-2xl bg-white border-2 border-gray-200 rounded-xl hover:border-primary-400 hover:shadow-md transition-all active:scale-95"
                                title="Cambiar icono"
                            >
                                {o.icon || '✨'}
                            </button>

                            {/* Icon Picker Dropdown */}
                            {showIconPicker === idx && (
                                <div className="absolute z-50 top-14 left-0 bg-white border-2 border-gray-200 rounded-xl shadow-2xl p-3 w-64">
                                    <div className="grid grid-cols-7 gap-1.5 max-h-48 overflow-y-auto">
                                        {AVAILABLE_ICONS.map((icon) => (
                                            <button
                                                key={icon}
                                                type="button"
                                                onClick={() => updateIcon(idx, icon)}
                                                className={`w-9 h-9 flex items-center justify-center text-xl rounded-lg hover:bg-primary-50 transition-colors ${o.icon === icon ? 'bg-primary-100 ring-2 ring-primary-400' : 'bg-gray-50'}`}
                                            >
                                                {icon}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setShowIconPicker(null)}
                                        className="mt-2 w-full py-1.5 text-xs text-gray-500 hover:text-gray-700 font-medium"
                                    >
                                        Cerrar
                                    </button>
                                </div>
                            )}
                        </div>

                        <div className="relative flex-grow">
                            <input
                                ref={el => optionRefs.current[idx] = el}
                                type="text"
                                value={o.text}
                                onChange={(e) => updateOption(idx, e.target.value)}
                                onKeyDown={(e) => handleKeyDown(e, idx)}
                                className="block w-full text-sm rounded-xl border-gray-200 bg-white p-3 shadow-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all font-medium pr-10"
                            />
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
                                <span className="text-[10px] text-gray-300 font-bold uppercase">#{idx + 1}</span>
                            </div>
                        </div>
                        <button type="button" onClick={() => {
                            const n = [...options];
                            n.splice(idx, 1);
                            setOptions(n);
                        }} className="text-gray-300 hover:text-red-500 transition-colors p-2 active:scale-90">
                            <TrashIcon className="h-5 w-5" />
                        </button>
                    </div>
                ))}
            </div>
            <div className="flex gap-3">
                <div className="relative flex-grow">
                    <input
                        ref={inputRef}
                        type="text"
                        value={newOption}
                        onChange={e => setNewOption(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                addOption();
                            }
                        }}
                        className="block w-full text-sm rounded-xl border-primary-100 bg-white p-4 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-semibold"
                        placeholder="Añadir nueva opción..."
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                        <PlusIcon className="h-5 w-5 text-primary-300" />
                    </div>
                </div>
                <button
                    type="button"
                    onClick={addOption}
                    className="px-6 py-2 bg-primary-600 text-white rounded-xl text-sm hover:bg-primary-700 font-bold shadow-lg shadow-primary-200 active:scale-95 transition-all"
                    disabled={!newOption.trim()}
                >
                    Añadir
                </button>
            </div>
            <div className="mt-8 pt-6 border-t border-gray-200">
                <label className="flex items-center gap-3 text-sm font-semibold text-gray-800 cursor-pointer group">
                    <input 
                        type="checkbox" 
                        checked={allowCustom} 
                        onChange={(e) => setAllowCustom(e.target.checked)} 
                        className="w-6 h-6 rounded-md border-gray-300 text-primary-600 focus:ring-primary-500 transition-all cursor-pointer shadow-sm"
                    />
                    <span className="group-hover:text-primary-700 transition-colors">Permitir que los usuarios añadan sus propias sugerencias</span>
                </label>

                <label className="flex items-center gap-3 text-sm font-semibold text-gray-800 cursor-pointer group mt-4">
                    <input 
                        type="checkbox" 
                        checked={allowMultiple} 
                        onChange={(e) => setAllowMultiple(e.target.checked)} 
                        className="w-6 h-6 rounded-md border-gray-300 text-primary-600 focus:ring-primary-500 transition-all cursor-pointer shadow-sm"
                    />
                    <span className="group-hover:text-primary-700 transition-colors">Permitir respuesta múltiple (seleccionar varias opciones)</span>
                </label>

                <label className="flex items-center gap-3 text-sm font-semibold text-gray-800 cursor-pointer group mt-4">
                    <input
                        type="checkbox"
                        checked={showProposerNames}
                        onChange={(e) => setShowProposerNames(e.target.checked)}
                        className="w-6 h-6 rounded-md border-gray-300 text-primary-600 focus:ring-primary-500 transition-all cursor-pointer shadow-sm"
                    />
                    <span className="group-hover:text-primary-700 transition-colors">
                        Mostrar nombres en la web pública
                        <span className="block text-xs font-medium text-gray-500 mt-0.5">Si está desactivado, el público solo ve propuestas y votos, sin nombres.</span>
                    </span>
                </label>

                {allowCustom && (
                    <div className="mt-5 pl-9 p-4 bg-white rounded-xl border border-primary-100 shadow-inner animate-in fade-in slide-in-from-top-2 duration-300">
                        <label className="block text-[11px] font-bold text-primary-600 uppercase tracking-widest mb-2.5">
                            Etiqueta del campo de sugerencia personalizada
                        </label>
                        <input
                            type="text"
                            value={customFieldLabel}
                            onChange={(e) => setCustomFieldLabel(e.target.value)}
                            className="block w-full text-sm rounded-xl border-gray-200 bg-gray-50/50 p-4 shadow-sm focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all font-medium text-gray-900"
                            placeholder="Ej: ¿Qué te gustaría proponer? (Opcional)"
                        />
                        <p className="mt-2 text-[10px] text-gray-500 flex items-center gap-1.5 font-medium">
                            <SparklesIcon className="w-3 h-3 text-primary-400" />
                            Si se deja vacío, se usará el texto predeterminado del sistema.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};


export default function ActivityManager() {
    const [searchParams, setSearchParams] = useSearchParams();
    const [items, setItems] = useState<Activity[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [editingItem, setEditingItem] = useState<Activity | null>(null);
    const [showCommentModal, setShowCommentModal] = useState(false);
    const [editingProposalKey, setEditingProposalKey] = useState<string | null>(null);
    const [editingProposalText, setEditingProposalText] = useState('');
    const [isSavingProposal, setIsSavingProposal] = useState(false);
    const [proposalToDelete, setProposalToDelete] = useState<NonNullable<Activity['user_comments']>[number] | null>(null);

    // Initialize tab from URL
    const initialTab = (searchParams.get('tab') as 'talleres' | 'eventos' | 'sugerencias') || 'talleres';
    const [activeTab, setActiveTab] = useState<'talleres' | 'eventos' | 'sugerencias'>(initialTab);

    // Sync URL when tab changes
    useEffect(() => {
        setSearchParams(prev => {
            prev.set('tab', activeTab);
            return prev;
        }, { replace: true });
    }, [activeTab, setSearchParams]);

    // Generic Form States
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [type, setType] = useState('taller');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [location, setLocation] = useState('');
    const [price, setPrice] = useState('');
    const [pricePeriod, setPricePeriod] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | Blob | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);

    // Specific Data States

    const [hasReminder, setHasReminder] = useState(false);
    const [notifySubscribers, setNotifySubscribers] = useState(false);
    const [pollOptions, setPollOptions] = useState<{ text: string; icon?: string }[]>([]);
    const [allowCustomSuggestions, setAllowCustomSuggestions] = useState(false);
    const [allowMultipleSelections, setAllowMultipleSelections] = useState(false);
    const [showProposerNames, setShowProposerNames] = useState(false);
    const [customFieldLabel, setCustomFieldLabel] = useState('');


    // Cropper States
    const [imageSrc, setImageSrc] = useState<string | null>(null);
    const [isCropModalOpen, setIsCropModalOpen] = useState(false);

    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [itemToDelete, setItemToDelete] = useState<number | null>(null);

    // Toast & Loader State
    const [toasts, setToasts] = useState<Toast[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [showCloseConfirm, setShowCloseConfirm] = useState(false);

    const removeToast = useCallback((id: string) => {
        setToasts(prev => prev.filter(t => t.id !== id));
    }, []);

    const addToast = useCallback((type: 'success' | 'error' | 'warning' | 'info', message: string) => {
        const id = Math.random().toString(36).substr(2, 9);
        setToasts(prev => [...prev, { id, type, message }]);
        setTimeout(() => removeToast(id), 5000);
    }, [removeToast]);

    const fetchItems = useCallback(async () => {
        setIsLoading(true);
        try {
            const response = await fetch(`${API_URL}/api/activities?active_only=false`);
            if (response.ok) {
                const data = await response.json();
                setItems(data);
            }
        } catch (error) {
            console.error('Error fetching activities:', error);
            addToast('error', 'Error al cargar las actividades');
        } finally {
            setIsLoading(false);
        }
    }, [addToast]);

    useEffect(() => {
        fetchItems();
    }, [fetchItems]);

    useEffect(() => {
        if (activeTab === 'talleres') setType('taller');
        else if (activeTab === 'eventos') setType('evento');
        else if (activeTab === 'sugerencias') setType('sugerencia');
        handleCloseModal();
    }, [activeTab]);



    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            const file = e.target.files[0];
            const reader = new FileReader();
            reader.onload = () => {
                setImageSrc(reader.result?.toString() || null);
                setIsCropModalOpen(true);
            };
            reader.readAsDataURL(file);
        }
    };

    const handleCropSave = async (croppedBlob: Blob) => {
        setIsSaving(true);
        try {
            setSelectedFile(croppedBlob);
            setPreviewUrl(URL.createObjectURL(croppedBlob));
            setIsCropModalOpen(false);
            setImageSrc(null);
        } catch (e) {
            console.error(e);
            addToast('error', "Error al procesar el recorte");
        } finally {
            setIsSaving(false);
        }
    };

    const handleCropCancel = () => {
        setIsCropModalOpen(false);
        setImageSrc(null);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (false) { // Condition removed
            addToast('warning', 'Por favor, añade al menos una sesión al horario.');
            return;
        }

        setIsSaving(true);
        const token = sessionStorage.getItem('access_token');

        try {
            const url = editingItem ? `${API_URL}/api/activities/${editingItem.id}` : `${API_URL}/api/activities`;
            const method = editingItem ? 'PUT' : 'POST';

            const formData = new FormData();
            formData.append('title', title);
            formData.append('description', description);
            formData.append('type', type);
            // Siempre enviar fechas en update ('' limpia); en create solo si hay valor.
            // ISO con Z evita que el backend trate la hora local como UTC naive.
            if (editingItem || startDate) {
                formData.append('start_date', startDate ? fromDateTimeLocalValue(startDate) : '');
            }
            if (editingItem || endDate) {
                formData.append('end_date', endDate ? fromDateTimeLocalValue(endDate) : '');
            }
            if (location) formData.append('location', location);
            if (price) formData.append('price', price);
            formData.append('price_period', pricePeriod || '');

            let activityDataObj: any = {};
            if (['taller', 'evento', 'retiro'].includes(type)) activityDataObj = { has_reminder: hasReminder };
            else if (type === 'sugerencia') activityDataObj = { 
                options: pollOptions, 
                allow_custom: allowCustomSuggestions,
                allow_multiple: allowMultipleSelections,
                show_proposer_names: showProposerNames,
                custom_field_label: customFieldLabel,
                ...(editingItem?.activity_data?.subscribers_notified_at
                    ? { subscribers_notified_at: editingItem.activity_data.subscribers_notified_at }
                    : {}),
            };

            formData.append('activity_data', JSON.stringify(activityDataObj));
            formData.append('notify_subscribers', notifySubscribers ? 'true' : 'false');

            if (selectedFile) {
                formData.append('image', selectedFile, 'activity.webp');
            }

            const response = await fetch(url, {
                method,
                headers: { 'Authorization': `Bearer ${token}` },
                body: formData
            });

            if (response.ok) {
                setIsSaving(false);
                handleCloseModal();
                addToast('success', editingItem ? 'Actualizado correctamente' : 'Guardado correctamente');
                // Refresh list in background (fetchItems sets its own loading state for the list)
                fetchItems();
            } else {
                addToast('error', 'Error al guardar');
            }
        } catch (error) {
            console.error('Error saving:', error);
            addToast('error', 'Error al guardar');
        } finally {
            setIsSaving(false);
        }
    };

    const proposalKey = (comment: NonNullable<Activity['user_comments']>[number]) =>
        `${comment.option}::${comment.text}::${comment.date}::${comment.id ?? ''}`;

    const startEditProposal = (comment: NonNullable<Activity['user_comments']>[number]) => {
        if (comment.option !== 'custom') {
            addToast('error', 'Solo se pueden editar las propuestas personalizadas');
            return;
        }
        setEditingProposalKey(proposalKey(comment));
        setEditingProposalText(comment.text);
    };

    const cancelEditProposal = () => {
        setEditingProposalKey(null);
        setEditingProposalText('');
    };

    const handleSaveProposal = async (comment: NonNullable<Activity['user_comments']>[number]) => {
        if (!editingItem) return;
        const nextText = editingProposalText.trim();
        if (!nextText) {
            addToast('error', 'El texto no puede estar vacío');
            return;
        }
        if (nextText === comment.text) {
            cancelEditProposal();
            return;
        }

        const token = sessionStorage.getItem('access_token');
        setIsSavingProposal(true);
        try {
            const res = await fetch(`${API_URL}/api/suggestions/custom-group`, {
                method: 'PUT',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    activity_id: editingItem.id,
                    text: comment.text,
                    new_text: nextText,
                }),
            });

            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                const savedText = data.text || nextText;
                addToast('success', 'Propuesta actualizada');
                setEditingItem((prev) =>
                    prev
                        ? {
                              ...prev,
                              user_comments: (prev.user_comments || []).map((c) =>
                                  c === comment ? { ...c, text: savedText } : c
                              ),
                          }
                        : prev
                );
                cancelEditProposal();
                await fetchItems();
            } else {
                const data = await res.json().catch(() => ({}));
                addToast('error', data.detail || 'Error al actualizar');
            }
        } catch (error) {
            console.error(error);
            addToast('error', 'Error al actualizar');
        } finally {
            setIsSavingProposal(false);
        }
    };

    const handleDeleteProposal = (comment: NonNullable<Activity['user_comments']>[number]) => {
        if (!editingItem) return;
        setProposalToDelete(comment);
    };

    const confirmDeleteProposal = async () => {
        if (!editingItem || !proposalToDelete) return;
        const comment = proposalToDelete;
        const token = sessionStorage.getItem('access_token');
        try {
            let res: Response;
            if (comment.option === 'custom') {
                const qs = new URLSearchParams({
                    activity_id: String(editingItem.id),
                    text: comment.text,
                });
                res = await fetch(`${API_URL}/api/suggestions/custom-group?${qs}`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${token}` },
                });
            } else if (comment.id) {
                res = await fetch(`${API_URL}/api/suggestions/${comment.id}`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${token}` },
                });
            } else {
                addToast('error', 'No se pudo identificar la propuesta');
                setProposalToDelete(null);
                return;
            }

            if (res.ok) {
                addToast('success', 'Propuesta eliminada');
                cancelEditProposal();
                setEditingItem((prev) =>
                    prev
                        ? {
                              ...prev,
                              user_comments: (prev.user_comments || []).filter((c) => c !== comment),
                          }
                        : prev
                );
                await fetchItems();
            } else {
                const data = await res.json().catch(() => ({}));
                addToast('error', data.detail || 'Error al eliminar');
            }
        } catch (error) {
            console.error(error);
            addToast('error', 'Error al eliminar');
        } finally {
            setProposalToDelete(null);
        }
    };

    const handleNotifySubscribers = async (item: Activity) => {
        if (item.activity_data?.subscribers_notified_at) return;
        setIsSaving(true);
        const token = sessionStorage.getItem('access_token');
        try {
            const response = await fetch(`${API_URL}/api/activities/${item.id}/notify-subscribers`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` },
            });
            if (response.ok) {
                addToast('success', 'Emails encolados para los suscriptores');
                await fetchItems();
            } else {
                const data = await response.json().catch(() => ({}));
                addToast('error', data.detail || 'No se pudieron enviar los emails');
            }
        } catch (error) {
            console.error('Error notifying subscribers:', error);
            addToast('error', 'Error al enviar emails');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDeleteClick = (id: number) => {
        setItemToDelete(id);
        setShowDeleteConfirm(true);
    };

    const handleDeleteConfirm = async () => {
        if (!itemToDelete) return;
        setIsSaving(true);
        const token = sessionStorage.getItem('access_token');
        try {
            const response = await fetch(`${API_URL}/api/activities/${itemToDelete}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (response.ok) {
                await fetchItems();
                setShowDeleteConfirm(false);
                addToast('success', 'Eliminado correctamente');
            } else {
                addToast('error', 'Error al eliminar');
            }
        } catch (error) {
            console.error('Error deleting:', error);
        } finally {
            setIsSaving(false);
        }
    };

    const handleToggleArchive = async (item: Activity) => {
        const nextActive = !item.is_active;
        setIsSaving(true);
        const token = sessionStorage.getItem('access_token');
        try {
            const formData = new FormData();
            formData.append('is_active', String(nextActive));
            const response = await fetch(`${API_URL}/api/activities/${item.id}`, {
                method: 'PUT',
                headers: { Authorization: `Bearer ${token}` },
                body: formData,
            });
            if (response.ok) {
                await fetchItems();
                addToast(
                    'success',
                    nextActive ? 'Votación restaurada como activa' : 'Votación archivada'
                );
            } else {
                addToast('error', 'No se pudo actualizar el estado');
            }
        } catch (error) {
            console.error('Error toggling archive:', error);
            addToast('error', 'Error al archivar/restaurar');
        } finally {
            setIsSaving(false);
        }
    };

    const handleEdit = (item: Activity) => {
        setEditingItem(item);
        setTitle(item.title);
        setDescription(item.description || '');
        setType(item.type);
        setStartDate(item.start_date ? toDateTimeLocalValue(item.start_date) : '');
        setEndDate(item.end_date ? toDateTimeLocalValue(item.end_date) : '');
        setLocation(item.location || '');
        setPrice(item.price || '');
        setPricePeriod(item.price_period || '');
        setPreviewUrl(item.image_url ? (item.image_url.startsWith('http') ? item.image_url : `${API_URL}${item.image_url}`) : null);

        const ad = item.activity_data || {};
        if (item.type === 'sugerencia') {
            // Ensure all options have an icon (migration for old data)
            const options = (ad.options || []).map((opt: any) => ({
                text: opt.text,
                icon: opt.icon || '✨'
            }));
            setPollOptions(options);
            setAllowCustomSuggestions(ad.allow_custom || false);
            setAllowMultipleSelections(ad.allow_multiple || false);
            setShowProposerNames(Boolean(ad.show_proposer_names));
            setCustomFieldLabel(ad.custom_field_label || '');
        } else setHasReminder(ad.has_reminder || false);

        setShowModal(true);
    };

    const handleCloseModal = () => {
        setShowModal(false);
        setEditingItem(null);
        setTitle('');
        setDescription('');
        setStartDate('');
        setEndDate('');
        setLocation('');
        setPrice('');
        setPricePeriod('');
        setSelectedFile(null);
        setPreviewUrl(null);
        setImageSrc(null);
        setIsCropModalOpen(false);

        setHasReminder(false);
        setNotifySubscribers(false);
        setPollOptions([]);
        setAllowCustomSuggestions(false);
        setAllowMultipleSelections(false);
        setShowProposerNames(false);
        setCustomFieldLabel('');

        setShowCloseConfirm(false);
    };

    const handleCloseAttempt = () => {
        if (title || description || pollOptions.length > 0) setShowCloseConfirm(true);
        else handleCloseModal();
    };

    const filteredItems = items.filter(item => {
        const now = new Date();
        const isExpired = item.end_date && new Date(item.end_date) < now;
        if (isExpired) return false;

        if (activeTab === 'talleres') return ['taller', 'curso'].includes(item.type);
        if (activeTab === 'eventos') return ['evento', 'retiro'].includes(item.type);
        if (activeTab === 'sugerencias') return item.type === 'sugerencia';
        return false;
    });

    return (
        <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
            {isSaving && <PageLoader />}
            <ToastNotification toasts={toasts} onRemove={removeToast} />

            {/* Cropper Modal */}
            {imageSrc && (
                <CropModal
                    open={isCropModalOpen}
                    onClose={handleCropCancel}
                    imageSrc={imageSrc}
                    onSave={handleCropSave}
                    aspectRatio={16 / 9}
                />
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Gestión de Actividades</h1>
                    <p className="mt-1 text-xs sm:text-sm text-gray-500">Administra talleres y sugerencias.</p>
                </div>
                <button onClick={() => setShowModal(true)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-primary-100 hover:bg-primary-500 transition-all active:scale-95">
                    <PlusIcon className="h-5 w-5" />
                    Nueva {activeTab === 'sugerencias' ? 'Sugerencia' : 'Actividad'}
                </button>
            </div>

            {/* Tabs */}
            <div className="border-b border-gray-100 bg-white/50 -mx-4 px-4 sm:mx-0 sm:px-0 sticky top-16 lg:top-24 z-30 backdrop-blur-md">
                <nav className="mobile-tabs-container hide-scrollbar -mb-px flex space-x-6 sm:space-x-8">
                    {['talleres', 'eventos', 'sugerencias'].map((tab) => (
                        <button
                            key={tab}
                            onClick={() => setActiveTab(tab as any)}
                            className={`${activeTab === tab ? 'border-primary-500 text-primary-600' : 'border-transparent text-gray-400 hover:text-gray-600'} whitespace-nowrap border-b-2 py-4 px-1 text-sm font-bold capitalize flex items-center gap-2 transition-all`}
                        >
                            {tab === 'talleres' && <SparklesIcon className="h-5 w-5 shrink-0" />}
                            {tab === 'eventos' && <SparklesIcon className="h-5 w-5 shrink-0" />}
                            {tab === 'sugerencias' && <ChatBubbleLeftRightIcon className="h-5 w-5 shrink-0" />}
                            {tab === 'talleres' ? 'Talleres y ciclos' : tab}
                        </button>
                    ))}
                </nav>
            </div>

            {isLoading ? (
                <div className="flex flex-col items-center justify-center py-20 gap-4">
                    <div className="w-10 h-10 border-4 border-primary-100 border-t-primary-600 rounded-full animate-spin"></div>
                    <p className="text-sm font-medium text-gray-400">Cargando...</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredItems.map((item) => (
                        <div key={item.id} className="flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm hover:shadow-md transition-all group">
                            <div className="h-40 sm:h-48 bg-gray-50 relative overflow-hidden">
                                {item.image_url ? (
                                    <img src={item.image_url.startsWith('http') ? item.image_url : `${API_URL}${item.image_url}`} alt={item.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                                ) : (
                                    <div className="flex h-full items-center justify-center opacity-10"><SparklesIcon className="h-16 w-16" /></div>
                                )}
                                {/* Featured Badge */}
                                {['taller', 'evento', 'retiro'].includes(item.type) && item.activity_data?.has_reminder && (
                                    <div className="absolute top-3 right-3 bg-amber-400 text-amber-900 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider shadow-lg flex items-center gap-1">
                                        <span>✨</span>
                                        <span>Destacado</span>
                                    </div>
                                )}
                            </div>
                            <div className="flex-1 p-5 sm:p-6">
                                <div className="flex flex-wrap items-center gap-2 mb-2">
                                    <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-primary-50 text-primary-700 tracking-wider transition-colors">{item.type}</span>
                                    {item.type === 'sugerencia' && !item.is_active && (
                                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-50 text-amber-700 tracking-wider border border-amber-100">
                                            Archivada
                                        </span>
                                    )}
                                </div>
                                <h3 className="text-lg font-bold text-gray-900 leading-tight">{item.title}</h3>
                                {item.description && <p className="mt-2 text-xs text-gray-500 line-clamp-2 leading-relaxed">{item.description}</p>}

                                {item.type === 'sugerencia' && (
                                    <div className="mt-4 space-y-3">
                                        <div className="space-y-1.5 min-h-[60px]">
                                            {item.activity_data?.options?.slice(0, 3).map((o: any, idx: number) => (
                                                <div key={idx} className="flex justify-between text-[11px] text-gray-600 bg-gray-50 px-3 py-1.5 rounded-lg border border-gray-100/50">
                                                    <span className="truncate pr-2">{o.icon} {o.text}</span>
                                                    <span className="font-bold text-primary-600 shrink-0">{item.vote_results?.[o.text] || 0}</span>
                                                </div>
                                            ))}
                                            {(item.activity_data?.options?.length || 0) > 3 && (
                                                <p className="text-[10px] text-gray-400 italic pl-1">Y {(item.activity_data.options.length - 3)} más...</p>
                                            )}
                                        </div>

                                        {item.user_comments && item.user_comments.length > 0 && (
                                            <button
                                                onClick={() => {
                                                    setEditingItem(item);
                                                    setShowCommentModal(true);
                                                }}
                                                className="w-full mt-2 py-2.5 px-3 bg-white border border-gray-200 rounded-xl text-[11px] font-bold text-gray-700 hover:border-primary-400 hover:text-primary-600 flex items-center justify-center gap-2 transition-all active:scale-95 shadow-sm"
                                            >
                                                <ChatBubbleLeftRightIcon className="h-4 w-4 text-primary-500" />
                                                Ver {item.user_comments.length} ideas
                                            </button>
                                        )}
                                    </div>
                                )}

                                {item.is_active && !item.activity_data?.subscribers_notified_at && (
                                    <button
                                        type="button"
                                        disabled={isSaving}
                                        onClick={() => handleNotifySubscribers(item)}
                                        className="w-full mt-4 py-2.5 px-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] font-bold text-amber-900 hover:bg-amber-100 hover:border-amber-300 flex items-center justify-center gap-2 transition-all active:scale-95 shadow-sm disabled:opacity-50"
                                    >
                                        <EnvelopeIcon className="h-4 w-4" />
                                        Enviar emails a suscriptores
                                    </button>
                                )}
                                {item.activity_data?.subscribers_notified_at && (
                                    <p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-emerald-600 flex items-center gap-1.5">
                                        <EnvelopeIcon className="h-3.5 w-3.5" />
                                        Emails ya enviados
                                    </p>
                                )}
                            </div>
                            <div className="flex border-t border-gray-100 bg-gray-50/30">
                                <button onClick={() => handleEdit(item)} className="flex-1 px-4 py-3 text-sm font-bold text-gray-600 hover:bg-white hover:text-primary-600 transition-all flex items-center justify-center gap-2 leading-none"><PencilIcon className="h-4 w-4" /> Editar</button>
                                <div className="w-px bg-gray-100"></div>
                                {item.type === 'sugerencia' && (
                                    <>
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() => handleToggleArchive(item)}
                                            className="flex-1 px-4 py-3 text-sm font-bold text-amber-600 hover:bg-amber-50 transition-all flex items-center justify-center gap-2 leading-none disabled:opacity-50"
                                        >
                                            {item.is_active ? (
                                                <><ArchiveBoxIcon className="h-4 w-4" /> Archivar</>
                                            ) : (
                                                <><ArrowPathIcon className="h-4 w-4" /> Restaurar</>
                                            )}
                                        </button>
                                        <div className="w-px bg-gray-100"></div>
                                    </>
                                )}
                                <button onClick={() => handleDeleteClick(item.id)} className="flex-1 px-4 py-3 text-sm font-bold text-red-500 hover:bg-red-50 transition-all flex items-center justify-center gap-2 leading-none"><TrashIcon className="h-4 w-4" /> Borrar</button>
                                <div className="w-px bg-gray-100"></div>
                                <a
                                    href={activityPublicPath(item)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex-1 px-4 py-3 text-sm font-bold text-blue-500 hover:bg-blue-50 transition-all flex items-center justify-center gap-2 leading-none"
                                >
                                    <EyeIcon className="h-4 w-4" /> Ver
                                </a>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <Transition show={showModal} as={Fragment}>
                <Dialog as="div" className="relative z-[60]" onClose={() => !isCropModalOpen && handleCloseAttempt()}>
                    <Transition.Child
                        as="div"
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-gray-600/80 backdrop-blur-sm transition-opacity" />
                    </Transition.Child>

                    <div className="fixed inset-0 z-10 overflow-y-auto">
                        <div className="flex min-h-full items-center justify-center p-3 sm:p-6">
                            <Transition.Child
                                as="div"
                                className="w-full max-w-6xl"
                                enter="ease-out duration-300"
                                enterFrom="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                                enterTo="opacity-100 translate-y-0 sm:scale-100"
                                leave="ease-in duration-200"
                                leaveFrom="opacity-100 translate-y-0 sm:scale-100"
                                leaveTo="opacity-0 translate-y-4 sm:translate-y-0 sm:scale-95"
                            >
                                <Dialog.Panel className="relative transform overflow-hidden rounded-2xl bg-white text-left shadow-2xl transition-all w-full max-h-[92vh] flex flex-col">
                                    <div className="flex justify-between items-center px-6 py-4 border-b shrink-0">
                                        <Dialog.Title as="h2" className="text-xl font-bold">
                                            {editingItem ? 'Editar' : 'Nueva'} {
                                                activeTab === 'sugerencias' ? 'Sugerencia' : 'Actividad'
                                            }
                                        </Dialog.Title>
                                        <button onClick={handleCloseAttempt} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                                            <XMarkIcon className="h-6 w-6 text-gray-400" />
                                        </button>
                                    </div>
                                    <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 min-h-0">
                                        <div className={`grid grid-cols-1 gap-5 mb-6 ${activeTab === 'sugerencias' ? 'lg:grid-cols-2' : 'md:grid-cols-2'}`}>
                                            {activeTab !== 'sugerencias' && (
                                                <div className="md:col-span-2">
                                                    <label className="block text-sm font-semibold text-gray-700 mb-1">Tipo de actividad</label>
                                                    <select
                                                        value={type}
                                                        onChange={e => setType(e.target.value)}
                                                        className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-bold text-lg text-gray-900"
                                                    >
                                                        {activeTab === 'talleres' && (
                                                            <>
                                                                <option value="taller">Taller</option>
                                                                <option value="curso">Curso</option>
                                                            </>
                                                        )}
                                                        {activeTab === 'eventos' && (
                                                            <>
                                                                <option value="evento">Evento</option>
                                                                <option value="retiro">Retiro</option>
                                                            </>
                                                        )}
                                                    </select>
                                                </div>
                                            )}
                                            <div className={activeTab === 'sugerencias' ? 'lg:col-span-2' : 'md:col-span-2'}>
                                                <label className="block text-sm font-semibold text-gray-700 mb-1">Título de la actividad</label>
                                                <input
                                                    type="text"
                                                    required
                                                    value={title}
                                                    onChange={e => setTitle(e.target.value)}
                                                    className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-bold text-lg text-gray-900 placeholder:font-normal"
                                                    placeholder="Ej: Curso intensivo de Hatha Yoga"
                                                />
                                            </div>

                                            <div className={activeTab === 'sugerencias' ? 'lg:col-span-2' : 'md:col-span-2'}>
                                                <label className="block text-sm font-semibold text-gray-700 mb-1">Descripción</label>
                                                <textarea
                                                    rows={activeTab === 'sugerencias' ? 2 : 4}
                                                    value={description}
                                                    onChange={e => setDescription(e.target.value)}
                                                    className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-medium text-gray-900"
                                                    placeholder="Describe los detalles de la actividad..."
                                                />
                                            </div>

                                            <div>
                                                <label className="block text-sm font-semibold text-gray-700 mb-1">Fecha y hora de inicio</label>
                                                <input
                                                    type="datetime-local"
                                                    value={startDate}
                                                    onChange={e => setStartDate(e.target.value)}
                                                    className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-medium text-gray-900"
                                                />
                                            </div>

                                            <div>
                                                <label className="block text-sm font-semibold text-gray-700 mb-1">Fecha y hora de fin (opcional)</label>
                                                <input
                                                    type="datetime-local"
                                                    value={endDate}
                                                    onChange={e => setEndDate(e.target.value)}
                                                    className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-medium text-gray-900"
                                                />
                                            </div>

                                            {activeTab !== 'sugerencias' && (
                                                <>
                                                    <div>
                                                        <label className="block text-sm font-semibold text-gray-700 mb-1">Ubicación</label>
                                                        <input
                                                            type="text"
                                                            value={location}
                                                            onChange={e => setLocation(e.target.value)}
                                                            className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-medium text-gray-900"
                                                            placeholder="Ej: Sala 1, Planta Baja"
                                                        />
                                                    </div>
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                                        <div>
                                                            <label className="block text-sm font-semibold text-gray-700 mb-1">Precio / Inversión</label>
                                                            <input
                                                                type="text"
                                                                value={price}
                                                                onChange={e => setPrice(e.target.value)}
                                                                className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-medium text-gray-900"
                                                                placeholder="Ej: 50€ o Gratuito"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-sm font-semibold text-gray-700 mb-1">Periodo</label>
                                                            <select
                                                                value={pricePeriod}
                                                                onChange={e => setPricePeriod(e.target.value)}
                                                                className="block w-full rounded-xl border-gray-200 bg-white p-3.5 shadow-sm focus:ring-4 focus:ring-primary-50/50 focus:border-primary-500 transition-all font-medium text-gray-900"
                                                            >
                                                                <option value="">Sin periodo</option>
                                                                {PRICE_PERIOD_OPTIONS.map((option) => (
                                                                    <option key={option.value} value={option.value}>
                                                                        {option.labelEs}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    </div>
                                                </>
                                            )}



                                            {activeTab === 'sugerencias' && (
                                                <div className="lg:row-span-2">
                                                    <PollOptionsEditor
                                                        options={pollOptions}
                                                        setOptions={setPollOptions}
                                                        allowCustom={allowCustomSuggestions}
                                                        setAllowCustom={setAllowCustomSuggestions}
                                                        allowMultiple={allowMultipleSelections}
                                                        setAllowMultiple={setAllowMultipleSelections}
                                                        showProposerNames={showProposerNames}
                                                        setShowProposerNames={setShowProposerNames}
                                                        customFieldLabel={customFieldLabel}
                                                        setCustomFieldLabel={setCustomFieldLabel}
                                                    />
                                                </div>
                                            )}

                                            {activeTab !== 'sugerencias' && (
                                                <div className="md:col-span-2">
                                                    <div className="flex items-center gap-3 bg-primary-50/50 p-4 rounded-xl border border-primary-100">
                                                        <input
                                                            type="checkbox"
                                                            id="hasReminder"
                                                            checked={hasReminder}
                                                            onChange={e => setHasReminder(e.target.checked)}
                                                            className="w-5 h-5 rounded text-primary-600 focus:ring-primary-500 border-gray-300"
                                                        />
                                                        <label htmlFor="hasReminder" className="text-sm font-bold text-primary-900">Publicar como un recordatorio destacado</label>
                                                    </div>
                                                </div>
                                            )}

                                            <div className={activeTab === 'sugerencias' ? '' : 'md:col-span-2'}>
                                                {editingItem?.activity_data?.subscribers_notified_at ? (
                                                    <div className="flex items-center gap-3 bg-emerald-50 p-4 rounded-xl border border-emerald-100 h-full">
                                                        <EnvelopeIcon className="h-5 w-5 text-emerald-600 shrink-0" />
                                                        <p className="text-sm font-bold text-emerald-900">
                                                            Emails ya enviados a los suscriptores
                                                            <span className="block text-xs font-medium text-emerald-800/80 mt-0.5">No se volverán a enviar automáticamente.</span>
                                                        </p>
                                                    </div>
                                                ) : (
                                                    <div className="flex items-center gap-3 bg-amber-50/70 p-4 rounded-xl border border-amber-100 h-full">
                                                        <input
                                                            type="checkbox"
                                                            id="notifySubscribers"
                                                            checked={notifySubscribers}
                                                            onChange={e => setNotifySubscribers(e.target.checked)}
                                                            className="w-5 h-5 rounded text-amber-600 focus:ring-amber-500 border-gray-300"
                                                        />
                                                        <label htmlFor="notifySubscribers" className="text-sm font-bold text-amber-950">
                                                            Notificar por email a los suscriptores
                                                            <span className="block text-xs font-medium text-amber-800/80 mt-0.5">Desactivado por defecto. Si no lo marcas, podrás enviarlos después desde la tarjeta.</span>
                                                        </label>
                                                    </div>
                                                )}
                                            </div>

                                            <div className={activeTab === 'sugerencias' ? '' : 'md:col-span-2'}>
                                                <label className="block text-sm font-semibold text-gray-700 mb-1">Imagen destacada</label>
                                                <div onClick={() => document.getElementById('file-upload')?.click()} className="mt-2 flex justify-center rounded-2xl border-2 border-dashed border-gray-200 px-6 py-6 cursor-pointer hover:bg-primary-50/30 hover:border-primary-300 transition-all relative group min-h-[140px]">
                                                    {previewUrl ? (
                                                        <div className="relative w-full">
                                                            <img
                                                                src={previewUrl}
                                                                alt="Preview"
                                                                className="h-36 w-full object-cover rounded-xl shadow-lg cursor-pointer hover:opacity-80 transition-opacity"
                                                                onClick={() => {
                                                                    if (previewUrl && !previewUrl.startsWith('data:')) {
                                                                        setImageSrc(previewUrl);
                                                                        setIsCropModalOpen(true);
                                                                    }
                                                                }}
                                                                title="Haz clic para volver a recortar esta imagen"
                                                            />
                                                            <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl flex items-center justify-center">
                                                                <PhotoIcon className="h-10 w-10 text-white" />
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="text-center self-center">
                                                            <PhotoIcon className="mx-auto h-10 w-10 text-gray-300 group-hover:text-primary-400 transition-colors" />
                                                            <p className="mt-2 text-sm text-gray-500">Haz clic para subir una imagen</p>
                                                        </div>
                                                    )}
                                                    <input id="file-upload" type="file" className="sr-only" onChange={handleFileChange} />
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex justify-end gap-3 pt-4 border-t bg-white sticky bottom-0">
                                            <button
                                                type="button"
                                                onClick={handleCloseAttempt}
                                                disabled={isSaving}
                                                className="px-4 py-2 border rounded-md font-medium text-gray-700 disabled:opacity-50"
                                            >
                                                Cancelar
                                            </button>
                                            <button
                                                type="submit"
                                                disabled={isSaving}
                                                className="px-6 py-2 bg-primary-600 text-white rounded-md font-bold hover:bg-primary-700 disabled:bg-primary-400 disabled:cursor-not-allowed flex items-center gap-2"
                                            >
                                                {isSaving ? (
                                                    <>
                                                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                        Guardando...
                                                    </>
                                                ) : 'Guardar'}
                                            </button>
                                        </div>
                                    </form>
                                </Dialog.Panel>
                            </Transition.Child>
                        </div>
                    </div>
                </Dialog>
            </Transition>

            <Transition show={showCloseConfirm} as={Fragment}>
                <Dialog as="div" className="relative z-[100]" onClose={() => setShowCloseConfirm(false)}>
                    <Transition.Child
                        as="div"
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-black/50 transition-opacity" />
                    </Transition.Child>

                    <div className="fixed inset-0 z-10 overflow-y-auto">
                        <div className="flex min-h-full items-center justify-center p-4">
                            <Transition.Child
                                as="div"
                                enter="ease-out duration-300"
                                enterFrom="opacity-0 scale-95"
                                enterTo="opacity-100 scale-100"
                                leave="ease-in duration-200"
                                leaveFrom="opacity-100 scale-100"
                                leaveTo="opacity-0 scale-95"
                            >
                                <Dialog.Panel className="bg-white p-6 rounded-2xl max-w-sm w-full text-center shadow-2xl">
                                    <Dialog.Title as="h3" className="text-lg font-bold">¿Cerrar sin guardar?</Dialog.Title>
                                    <p className="mt-2 text-sm text-gray-500">Perderás los cambios realizados en esta actividad.</p>
                                    <div className="mt-6 flex justify-center gap-3">
                                        <button onClick={() => setShowCloseConfirm(false)} className="px-4 py-2 border rounded-xl font-medium hover:bg-gray-50 transition-colors">No, seguir editando</button>
                                        <button onClick={handleCloseModal} className="px-4 py-2 bg-red-600 text-white rounded-xl font-medium hover:bg-red-700 transition-colors">Sí, cerrar</button>
                                    </div>
                                </Dialog.Panel>
                            </Transition.Child>
                        </div>
                    </div>
                </Dialog>
            </Transition>

            <Transition show={showDeleteConfirm} as={Fragment}>
                <Dialog as="div" className="relative z-[100]" onClose={() => setShowDeleteConfirm(false)}>
                    <Transition.Child
                        as="div"
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-black/50 transition-opacity" />
                    </Transition.Child>

                    <div className="fixed inset-0 z-10 overflow-y-auto">
                        <div className="flex min-h-full items-center justify-center p-4">
                            <Transition.Child
                                as="div"
                                enter="ease-out duration-300"
                                enterFrom="opacity-0 scale-95"
                                enterTo="opacity-100 scale-100"
                                leave="ease-in duration-200"
                                leaveFrom="opacity-100 scale-100"
                                leaveTo="opacity-0 scale-95"
                            >
                                <Dialog.Panel className="bg-white p-6 rounded-2xl max-w-sm w-full text-center shadow-2xl">
                                    <Dialog.Title as="h3" className="text-lg font-bold text-red-600">¿Eliminar actividad?</Dialog.Title>
                                    <p className="mt-2 text-sm text-gray-500">Esta acción no se puede deshacer y eliminará todos los datos asociados.</p>
                                    <div className="mt-6 flex justify-center gap-3">
                                        <button
                                            onClick={() => setShowDeleteConfirm(false)}
                                            disabled={isSaving}
                                            className="px-4 py-2 border rounded-xl font-medium hover:bg-gray-50 transition-colors disabled:opacity-50"
                                        >
                                            Cancelar
                                        </button>
                                        <button
                                            onClick={handleDeleteConfirm}
                                            disabled={isSaving}
                                            className="px-4 py-2 bg-red-600 text-white rounded-xl font-medium hover:bg-red-700 transition-colors disabled:bg-red-400 disabled:cursor-not-allowed flex items-center gap-2"
                                        >
                                            {isSaving ? (
                                                <>
                                                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                    Eliminando...
                                                </>
                                            ) : 'Eliminar'}
                                        </button>
                                    </div>
                                </Dialog.Panel>
                            </Transition.Child>
                        </div>
                    </div>
                </Dialog>
            </Transition>

            {/* Comment Preview Modal */}
            <Transition show={showCommentModal && !!editingItem} as={Fragment}>
                <Dialog as="div" className="relative z-[100]" onClose={() => setShowCommentModal(false)}>
                    <Transition.Child
                        as="div"
                        enter="ease-out duration-300"
                        enterFrom="opacity-0"
                        enterTo="opacity-100"
                        leave="ease-in duration-200"
                        leaveFrom="opacity-100"
                        leaveTo="opacity-0"
                    >
                        <div className="fixed inset-0 bg-black/50 transition-opacity" />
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
                                    className="bg-white rounded-3xl w-full relative shadow-2xl overflow-hidden flex flex-col max-h-[94vh]"
                                    style={{ width: 'min(98vw, 96rem)', maxWidth: '96rem' }}
                                >
                                    <div className="p-5 sm:p-8 border-b flex justify-between items-center bg-gray-50/50 shrink-0">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2 bg-primary-100 rounded-xl">
                                                <ChatBubbleLeftRightIcon className="h-5 w-5 text-primary-600" />
                                            </div>
                                            <div>
                                                <Dialog.Title as="h3" className="text-lg font-bold text-gray-900">Propuestas y Comentarios</Dialog.Title>
                                                <p className="text-xs text-gray-500 font-medium">{editingItem?.title}</p>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => {
                                                cancelEditProposal();
                                                setShowCommentModal(false);
                                            }}
                                            className="p-2 hover:bg-gray-200 rounded-full text-gray-400 transition-colors"
                                        >
                                            <XMarkIcon className="h-6 w-6" />
                                        </button>
                                    </div>

                                    <div className="p-5 sm:p-8 overflow-y-auto custom-scrollbar">
                                        {editingItem?.user_comments && editingItem.user_comments.length > 0 ? (
                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                            {editingItem.user_comments.map((comment, idx) => {
                                                const key = proposalKey(comment);
                                                const isEditing = editingProposalKey === key;
                                                return (
                                                <div key={idx} className="bg-white border border-gray-100 rounded-2xl p-5 sm:p-6 shadow-sm space-y-3 relative group hover:border-primary-200 transition-all flex flex-col">
                                                    <div className="absolute top-0 left-0 w-1.5 h-full bg-primary-100 rounded-full group-hover:bg-primary-500 transition-colors" />
                                                    {isEditing ? (
                                                        <textarea
                                                            value={editingProposalText}
                                                            onChange={(e) => setEditingProposalText(e.target.value)}
                                                            rows={3}
                                                            className="w-full rounded-xl border border-primary-200 bg-white px-4 py-3 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary-200 ml-2"
                                                        />
                                                    ) : (
                                                        <p className="text-gray-800 text-base leading-relaxed italic pl-2">
                                                            "{comment.text}"
                                                        </p>
                                                    )}
                                                    {(comment.contact_name || comment.contact) && (
                                                        <p className="text-xs text-gray-500 pl-2">
                                                            {[comment.contact_name, comment.contact].filter(Boolean).join(' · ')}
                                                        </p>
                                                    )}
                                                    {comment.supporters && comment.supporters.length > 0 && (
                                                        <ul className="space-y-1 text-xs text-gray-600 pl-2">
                                                            {comment.supporters.map((supporter, sIdx) => (
                                                                <li key={sIdx}>
                                                                    {[supporter.name, supporter.contact].filter(Boolean).join(' · ') || 'Sin contacto'}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    )}
                                                    <div className="flex flex-wrap justify-between items-center pt-3 border-t border-gray-50 text-[10px] uppercase tracking-widest font-black pl-2 gap-2 mt-auto">
                                                        <span className={comment.option === 'custom' ? 'text-primary-600 bg-primary-50 px-2 py-1 rounded' : 'text-gray-400'}>
                                                            {comment.option === 'custom' ? '💡 Propuesta Personalizada' : (comment.option ? `Voto: ${comment.option}` : 'Sin voto')}
                                                            {comment.votes ? ` · ${comment.votes} ${(comment.votes || 0) === 1 ? 'voto' : 'votos'}` : ''}
                                                        </span>
                                                        <div className="flex items-center gap-2 flex-wrap justify-end">
                                                            <span className="text-gray-400 whitespace-nowrap">
                                                                {new Date(comment.date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })}
                                                            </span>
                                                            {isEditing ? (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isSavingProposal}
                                                                        onClick={cancelEditProposal}
                                                                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-black text-gray-600 hover:bg-gray-50 rounded-lg border border-gray-200 transition-all disabled:opacity-50"
                                                                    >
                                                                        Cancelar
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isSavingProposal || !editingProposalText.trim()}
                                                                        onClick={() => handleSaveProposal(comment)}
                                                                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-black text-white bg-primary-600 hover:bg-primary-700 rounded-lg transition-all disabled:opacity-50"
                                                                    >
                                                                        {isSavingProposal ? 'Guardando...' : 'Guardar'}
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    {comment.option === 'custom' && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => startEditProposal(comment)}
                                                                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-black text-primary-700 hover:bg-primary-50 rounded-lg border border-primary-100 transition-all"
                                                                        >
                                                                            <PencilIcon className="h-3.5 w-3.5" />
                                                                            Editar
                                                                        </button>
                                                                    )}
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDeleteProposal(comment)}
                                                                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-black text-red-600 hover:bg-red-50 rounded-lg border border-red-100 transition-all"
                                                                    >
                                                                        <TrashIcon className="h-3.5 w-3.5" />
                                                                        Eliminar
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                                );
                                            })}
                                            </div>
                                        ) : (
                                            <div className="text-center py-20 text-gray-400">
                                                <ChatBubbleLeftRightIcon className="h-12 w-12 mx-auto mb-4 opacity-20" />
                                                <p className="italic font-medium">No hay comentarios ni propuestas personalizadas para esta actividad.</p>
                                            </div>
                                        )}
                                    </div>

                                    <div className="p-6 border-t bg-gray-50/50 flex justify-end">
                                        <button
                                            onClick={() => {
                                                cancelEditProposal();
                                                setShowCommentModal(false);
                                            }}
                                            className="px-8 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-black uppercase tracking-widest hover:bg-gray-800 transition-all shadow-lg shadow-gray-200"
                                        >
                                            Cerrar
                                        </button>
                                    </div>
                                </Dialog.Panel>
                            </Transition.Child>
                        </div>
                    </div>
                </Dialog>
            </Transition>

            <ConfirmModal
                isOpen={!!proposalToDelete}
                onClose={() => setProposalToDelete(null)}
                onConfirm={confirmDeleteProposal}
                title="Eliminar propuesta"
                message={`¿Eliminar "${(proposalToDelete?.text || 'esta propuesta').slice(0, 60)}"? Se borrarán todos los votos asociados.`}
                confirmText="Eliminar"
                type="danger"
                zIndex="z-[120]"
            />
        </div>
    );
}
