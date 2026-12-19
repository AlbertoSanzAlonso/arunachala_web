import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Reorder } from 'framer-motion';
import {
    PlusIcon,
    PencilIcon,
    TrashIcon,
    PhotoIcon,
    TicketIcon,
    EyeIcon,
    ArrowsUpDownIcon,
    ChevronUpIcon,
    ChevronDownIcon,
    Bars3Icon
} from '@heroicons/react/24/outline';
import { API_BASE_URL } from '../../config';
import { getImageUrl } from '../../utils/imageUtils';
import { formatPriceWithPeriod, PRICE_PERIOD_OPTIONS } from '../../utils/priceUtils';
import PageLoader from '../../components/ui/PageLoader';
import CropModal from '../../components/ui/modals/CropModal';

interface Promotion {
    id: number;
    title: string;
    description: string | null;
    discount_code: string | null;
    discount_percentage: number | null;
    price: string | null;
    price_period: string | null;
    image_url: string | null;
    start_date: string | null;
    end_date: string | null;
    is_active: boolean;
    is_tarifa: boolean;
    display_order?: number | null;
    translations: any | null;
}

export default function PromotionManager() {
    const [items, setItems] = useState<Promotion[]>([]);
    const [activeTab, setActiveTab] = useState<'tarifas' | 'promociones'>('tarifas');
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [showModal, setShowModal] = useState(false);
    const [editingItem, setEditingItem] = useState<Promotion | null>(null);

    // Form States
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [price, setPrice] = useState('');
    const [pricePeriod, setPricePeriod] = useState('');
    const [discountCode, setDiscountCode] = useState('');
    const [discountPercentage, setDiscountPercentage] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [isActive, setIsActive] = useState(true);
    const [isTarifa, setIsTarifa] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | Blob | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);

    // Cropper States
    const [imageSrc, setImageSrc] = useState<string | null>(null);
    const [isCropModalOpen, setIsCropModalOpen] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [itemToDelete, setItemToDelete] = useState<number | null>(null);

    // Ordering States (Tarifas)
    const [isReorderMode, setIsReorderMode] = useState(false);
    const [reorderDraft, setReorderDraft] = useState<Promotion[]>([]);
    const [hasOrderChanges, setHasOrderChanges] = useState(false);
    const [isSavingOrder, setIsSavingOrder] = useState(false);

    const tarifaItems = useMemo(
        () =>
            items
                .filter(item => item.is_tarifa)
                .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || a.id - b.id),
        [items]
    );

    const promoItems = useMemo(
        () => items.filter(item => !item.is_tarifa),
        [items]
    );

    useEffect(() => {
        fetchItems();
    }, []);

    const fetchItems = async () => {
        setIsLoading(true);
        try {
            const token = sessionStorage.getItem('access_token');
            const response = await fetch(`${API_BASE_URL}/api/promotions/all`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (response.ok) {
                const data = await response.json();
                setItems(data);
            }
        } catch (error) {
            console.error('Error fetching promotions:', error);
        } finally {
            setIsLoading(false);
        }
    };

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
        setIsSaving(true);
        const token = sessionStorage.getItem('access_token');

        try {
            // Nueva imagen subida, imagen existente, o null si el usuario la eliminó
            let finalImageUrl: string | null = null;
            if (selectedFile) {
                const formData = new FormData();
                if (selectedFile instanceof Blob && !(selectedFile instanceof File)) {
                    formData.append('file', selectedFile, 'promo.webp');
                } else {
                    formData.append('file', selectedFile);
                }

                const uploadRes = await fetch(`${API_BASE_URL}/api/upload/image?folder=general`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` },
                    body: formData
                });
                if (uploadRes.ok) {
                    const uploadData = await uploadRes.json();
                    finalImageUrl = uploadData.url;
                }
            } else if (previewUrl) {
                finalImageUrl = editingItem?.image_url || null;
            }

            const promoData = {
                title,
                description,
                price: price || null,
                price_period: isTarifa ? (pricePeriod || null) : null,
                discount_code: discountCode || null,
                discount_percentage: discountPercentage ? parseInt(discountPercentage) : null,
                image_url: finalImageUrl,
                start_date: startDate ? new Date(startDate).toISOString() : null,
                end_date: endDate ? new Date(endDate).toISOString() : null,
                is_active: isActive,
                is_tarifa: isTarifa
            };

            const url = editingItem
                ? `${API_BASE_URL}/api/promotions/${editingItem.id}`
                : `${API_BASE_URL}/api/promotions/`;

            const method = editingItem ? 'PUT' : 'POST';

            const response = await fetch(url, {
                method,
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(promoData)
            });

            if (response.ok) {
                await fetchItems();
                handleCloseModal();
            } else {
                const error = await response.json();
                alert(error.detail || 'Error al guardar');
            }
        } catch (error) {
            console.error('Error saving promotion:', error);
            alert('Error al guardar');
        } finally {
            setIsSaving(false);
        }
    };

    const handleEdit = (item: Promotion) => {
        setEditingItem(item);
        setTitle(item.title);
        setDescription(item.description || '');
        setPrice(item.price || '');
        setPricePeriod(item.price_period || '');
        setDiscountCode(item.discount_code || '');
        setDiscountPercentage(item.discount_percentage?.toString() || '');
        setStartDate(item.start_date ? new Date(item.start_date).toISOString().slice(0, 16) : '');
        setEndDate(item.end_date ? new Date(item.end_date).toISOString().slice(0, 16) : '');
        setIsActive(item.is_active);
        setIsTarifa(item.is_tarifa ?? false);
        setPreviewUrl(getImageUrl(item.image_url));
        setActiveTab(item.is_tarifa ? 'tarifas' : 'promociones');
        setShowModal(true);
    };

    const handleDeleteConfirm = async () => {
        if (!itemToDelete) return;
        setIsSaving(true);
        const token = sessionStorage.getItem('access_token');
        try {
            const response = await fetch(`${API_BASE_URL}/api/promotions/${itemToDelete}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (response.ok) {
                await fetchItems();
                setShowDeleteConfirm(false);
                setItemToDelete(null);
            }
        } catch (error) {
            console.error('Error deleting promotion:', error);
        } finally {
            setIsSaving(false);
        }
    };

    const persistTarifaOrder = async (orderedTarifas: Promotion[]) => {
        const payload = orderedTarifas.map((item, index) => ({
            id: item.id,
            display_order: index
        }));
        const orderMap = new Map(payload.map(p => [p.id, p.display_order]));
        setItems(prev =>
            prev.map(item =>
                orderMap.has(item.id)
                    ? { ...item, display_order: orderMap.get(item.id)! }
                    : item
            )
        );

        const token = sessionStorage.getItem('access_token');
        const response = await fetch(`${API_BASE_URL}/api/promotions/reorder`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error('Error al guardar el orden de tarifas');
        }
    };

    const handleQuickMoveTarifa = async (fromIndex: number, toIndex: number) => {
        if (toIndex < 0 || toIndex >= tarifaItems.length || fromIndex === toIndex || isSavingOrder) {
            return;
        }
        const updated = [...tarifaItems];
        const [moved] = updated.splice(fromIndex, 1);
        updated.splice(toIndex, 0, moved);

        setIsSavingOrder(true);
        try {
            await persistTarifaOrder(updated);
        } catch (error) {
            console.error('Error reordering tarifas:', error);
            alert('No se pudo actualizar el orden de las tarifas');
            await fetchItems();
        } finally {
            setIsSavingOrder(false);
        }
    };

    const handleEnterReorderMode = () => {
        setReorderDraft(tarifaItems);
        setHasOrderChanges(false);
        setIsReorderMode(true);
    };

    const handleCancelReorderMode = () => {
        setIsReorderMode(false);
        setReorderDraft([]);
        setHasOrderChanges(false);
    };

    const handleDraftReorder = (newOrder: Promotion[]) => {
        setReorderDraft(newOrder);
        setHasOrderChanges(true);
    };

    const handleDraftMove = (fromIndex: number, toIndex: number) => {
        if (toIndex < 0 || toIndex >= reorderDraft.length || fromIndex === toIndex) return;
        const updated = [...reorderDraft];
        const [moved] = updated.splice(fromIndex, 1);
        updated.splice(toIndex, 0, moved);
        setReorderDraft(updated);
        setHasOrderChanges(true);
    };

    const handleSaveReorderMode = async () => {
        setIsSavingOrder(true);
        try {
            await persistTarifaOrder(reorderDraft);
            setIsReorderMode(false);
            setHasOrderChanges(false);
        } catch (error) {
            console.error('Error saving tarifa order:', error);
            alert('No se pudo guardar el orden de las tarifas');
            await fetchItems();
        } finally {
            setIsSavingOrder(false);
        }
    };

    const handleCloseModal = () => {
        setShowModal(false);
        setEditingItem(null);
        setTitle('');
        setDescription('');
        setPrice('');
        setPricePeriod('');
        setDiscountCode('');
        setDiscountPercentage('');
        setStartDate('');
        setEndDate('');
        setIsActive(true);
        // keep isTarifa as the active tab context if we were just closing
        setIsTarifa(activeTab === 'tarifas');
        setSelectedFile(null);
        setPreviewUrl(null);
    };

    return (
        <div className="space-y-6">
            {isSaving && <PageLoader />}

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
                    <h1 className="text-2xl font-bold text-gray-900">Tarifas y Promociones</h1>
                    <p className="text-sm text-gray-500">Gestiona las tarifas de actividades y las promociones y ofertas de la web.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {activeTab === 'tarifas' && isReorderMode ? (
                        <>
                            <button
                                type="button"
                                onClick={handleCancelReorderMode}
                                disabled={isSavingOrder}
                                className="inline-flex items-center justify-center rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-gray-700 border border-gray-200 shadow-sm hover:bg-gray-50 transition-all"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveReorderMode}
                                disabled={!hasOrderChanges || isSavingOrder}
                                className={`inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg transition-all ${
                                    hasOrderChanges && !isSavingOrder
                                        ? 'bg-green-600 text-white hover:bg-green-500'
                                        : 'bg-gray-200 text-gray-500 cursor-not-allowed shadow-none'
                                }`}
                            >
                                {isSavingOrder ? 'Guardando...' : 'Guardar orden'}
                            </button>
                        </>
                    ) : (
                        <>
                            {activeTab === 'tarifas' && tarifaItems.length > 1 && (
                                <button
                                    type="button"
                                    onClick={handleEnterReorderMode}
                                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-gray-700 border border-gray-200 shadow-sm hover:bg-gray-50 transition-all"
                                >
                                    <ArrowsUpDownIcon className="h-5 w-5 text-gray-500" />
                                    Ordenar tarifas
                                </button>
                            )}
                            <button
                                onClick={() => {
                                    setIsTarifa(activeTab === 'tarifas');
                                    setShowModal(true);
                                }}
                                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white shadow-lg hover:bg-indigo-500 transition-all"
                            >
                                <PlusIcon className="h-5 w-5" />
                                {activeTab === 'tarifas' ? 'Nueva Tarifa' : 'Nueva Promoción'}
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Tabs */}
            <div className="flex space-x-2 border-b border-gray-200">
                <button
                    onClick={() => {
                        setActiveTab('tarifas');
                    }}
                    className={`py-3 px-6 text-sm font-bold border-b-2 transition-colors ${activeTab === 'tarifas' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
                >
                    Tarifas
                </button>
                <button
                    onClick={() => {
                        setActiveTab('promociones');
                        handleCancelReorderMode();
                    }}
                    className={`py-3 px-6 text-sm font-bold border-b-2 transition-colors ${activeTab === 'promociones' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
                >
                    Promociones
                </button>
            </div>

            {isLoading ? (
                <div className="flex justify-center py-20"><div className="w-10 h-10 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div></div>
            ) : activeTab === 'tarifas' && isReorderMode ? (
                <div className="max-w-3xl mx-auto space-y-4">
                    <div className="rounded-2xl bg-indigo-50/70 border border-indigo-100 px-4 py-3 text-sm text-indigo-900 flex items-center gap-2">
                        <ArrowsUpDownIcon className="h-5 w-5 text-indigo-600 shrink-0" />
                        <span>Arrastra las tarifas o usa las flechas para elegir el orden en que aparecerán en la modal de tarifas de Yoga. Pulsa <strong>Guardar orden</strong> al terminar.</span>
                    </div>
                    <Reorder.Group
                        axis="y"
                        values={reorderDraft}
                        onReorder={handleDraftReorder}
                        className="space-y-3"
                    >
                        {reorderDraft.map((item, idx) => (
                            <Reorder.Item
                                key={item.id}
                                value={item}
                                className="flex items-center gap-4 p-4 bg-white rounded-2xl border border-gray-200 shadow-sm cursor-grab active:cursor-grabbing hover:border-indigo-300 hover:shadow-md transition-all select-none"
                            >
                                <div className="flex items-center gap-3 shrink-0">
                                    <Bars3Icon className="h-5 w-5 text-gray-400" />
                                    <span className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold flex items-center justify-center">
                                        #{idx + 1}
                                    </span>
                                </div>

                                <div className="h-12 w-16 rounded-xl overflow-hidden bg-gray-50 shrink-0 flex items-center justify-center border border-gray-100">
                                    {item.image_url ? (
                                        <img
                                            src={getImageUrl(item.image_url)}
                                            alt={item.title}
                                            className="h-full w-full object-cover pointer-events-none"
                                        />
                                    ) : (
                                        <TicketIcon className="h-6 w-6 text-gray-300" />
                                    )}
                                </div>

                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <p className="font-bold text-gray-900 truncate">{item.title}</p>
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${item.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                                            {item.is_active ? 'Activa' : 'Borrador'}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 mt-1">
                                        {item.price && (
                                            <span className="text-xs font-bold text-forest">
                                                {formatPriceWithPeriod(item.price, item.price_period)}
                                            </span>
                                        )}
                                        {item.description && (
                                            <span className="text-xs text-gray-400 truncate">{item.description}</span>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleDraftMove(idx, idx - 1)}
                                        disabled={idx === 0}
                                        title="Subir posición"
                                        className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                    >
                                        <ChevronUpIcon className="h-4 w-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDraftMove(idx, idx + 1)}
                                        disabled={idx === reorderDraft.length - 1}
                                        title="Bajar posición"
                                        className="p-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                                    >
                                        <ChevronDownIcon className="h-4 w-4" />
                                    </button>
                                </div>
                            </Reorder.Item>
                        ))}
                    </Reorder.Group>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {(activeTab === 'tarifas' ? tarifaItems : promoItems).map((item, idx) => (
                        <div key={item.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
                            <div className="h-40 bg-gray-50 relative">
                                {item.image_url ? (
                                    <img src={getImageUrl(item.image_url)} alt={item.title} className="w-full h-full object-cover" />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center text-gray-300"><TicketIcon className="h-12 w-12" /></div>
                                )}
                                {activeTab === 'tarifas' && (
                                    <div className="absolute top-3 left-3 flex items-center gap-1 bg-white/95 backdrop-blur-sm rounded-full px-2 py-1 shadow-sm border border-gray-200/80">
                                        <label htmlFor={`tarifa-order-${item.id}`} className="text-[11px] font-bold text-gray-500 pl-1">
                                            Orden:
                                        </label>
                                        <select
                                            id={`tarifa-order-${item.id}`}
                                            value={idx}
                                            disabled={isSavingOrder || tarifaItems.length <= 1}
                                            onChange={(e) => handleQuickMoveTarifa(idx, Number(e.target.value))}
                                            aria-label={`Orden de ${item.title}`}
                                            className="bg-transparent text-xs font-bold text-indigo-700 focus:outline-none cursor-pointer pr-1 disabled:cursor-default"
                                        >
                                            {tarifaItems.map((_, posIdx) => (
                                                <option key={posIdx} value={posIdx}>
                                                    #{posIdx + 1}
                                                </option>
                                            ))}
                                        </select>
                                        {tarifaItems.length > 1 && (
                                            <div className="flex items-center border-l border-gray-200 pl-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleQuickMoveTarifa(idx, idx - 1)}
                                                    disabled={idx === 0 || isSavingOrder}
                                                    title="Mostrar antes"
                                                    className="p-0.5 text-gray-500 hover:text-indigo-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                                >
                                                    <ChevronUpIcon className="h-3.5 w-3.5" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleQuickMoveTarifa(idx, idx + 1)}
                                                    disabled={idx === tarifaItems.length - 1 || isSavingOrder}
                                                    title="Mostrar después"
                                                    className="p-0.5 text-gray-500 hover:text-indigo-600 disabled:opacity-30 disabled:cursor-not-allowed"
                                                >
                                                    <ChevronDownIcon className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}
                                <div className="absolute top-3 right-3">
                                    <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase ${item.is_active ? 'bg-green-500 text-white' : 'bg-gray-400 text-white'}`}>
                                        {item.is_active ? 'Activa' : 'Borrador'}
                                    </span>
                                </div>
                            </div>
                            <div className="p-5 flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                    <h3 className="font-bold text-gray-900">{item.title}</h3>
                                </div>
                                <p className="text-sm text-gray-500 mt-1 line-clamp-2">{item.description}</p>
                                <div className="mt-4 flex items-center gap-2">
                                    {item.price && (
                                        <span className="px-2 py-1 bg-forest/10 text-forest rounded text-xs font-bold tracking-wider">
                                            {formatPriceWithPeriod(item.price, item.price_period)}
                                        </span>
                                    )}
                                    {item.discount_code && <span className="px-2 py-1 bg-indigo-50 text-indigo-700 rounded text-xs font-mono font-bold tracking-wider">{item.discount_code}</span>}
                                    {item.discount_percentage && <span className="px-2 py-1 bg-indigo-600 text-white rounded text-xs font-bold">-{item.discount_percentage}%</span>}
                                </div>
                            </div>
                            <div className="flex border-t border-gray-100 bg-gray-50/50">
                                <button onClick={() => handleEdit(item)} className="flex-1 py-3 text-sm font-bold text-gray-600 hover:bg-white flex items-center justify-center gap-2 transition-colors"><PencilIcon className="h-4 w-4" /> Editar</button>
                                <button onClick={() => { setItemToDelete(item.id); setShowDeleteConfirm(true); }} className="flex-1 py-3 text-sm font-bold text-red-500 hover:bg-red-50 flex items-center justify-center gap-2 transition-colors"><TrashIcon className="h-4 w-4" /> Eliminar</button>
                                <a
                                    href={item.is_tarifa ? '/clases-de-yoga?tarifas=1' : '/promociones'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex-1 py-3 text-sm font-bold text-blue-500 hover:bg-blue-50 flex items-center justify-center gap-2 transition-colors"
                                >
                                    <EyeIcon className="h-4 w-4" /> Ver
                                </a>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Modal */}
            {showModal && createPortal(
                <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm flex items-center justify-center z-[200] p-4">
                    <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="px-8 py-6 border-b border-gray-100 flex justify-between items-center">
                            <h3 className="text-xl font-bold text-gray-900">{editingItem ? (isTarifa ? 'Editar Tarifa' : 'Editar Promoción') : (isTarifa ? 'Nueva Tarifa' : 'Nueva Promoción')}</h3>
                            <button onClick={() => { if (!isCropModalOpen) handleCloseModal(); }} className="p-2 hover:bg-gray-100 rounded-full text-gray-400 transition-colors"> &times; </button>
                        </div>
                        <form onSubmit={handleSubmit} className="p-8 space-y-5 overflow-y-auto">
                            {/* Hidden toggle, handled by creating from specific tab but keeping logic for safety */}
                            {false && (
                                <div className="flex items-center justify-between p-4 bg-forest/5 rounded-2xl border border-forest/10">
                                    <div>
                                        <p className="text-sm font-bold text-gray-900">Registrar como Tarifa Regular</p>
                                    </div>
                                    <button type="button" onClick={() => setIsTarifa(!isTarifa)} className={`w-12 h-6 rounded-full transition-all relative ${isTarifa ? 'bg-forest' : 'bg-gray-300'}`}>
                                        <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${isTarifa ? 'left-7' : 'left-1'}`} />
                                    </button>
                                </div>
                            )}

                            <div>
                                <label className="block text-sm font-bold text-gray-700 mb-1">{isTarifa ? 'Nombre de la Tarifa / Actividad *' : 'Título *'}</label>
                                <input type="text" required value={title} onChange={e => setTitle(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" placeholder={isTarifa ? "Ej: Yoga Mensual" : "Ej: Oferta de Invierno"} />
                            </div>

                            {isTarifa ? (
                                <>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-bold text-gray-700 mb-1">Precio *</label>
                                            <input type="text" required={isTarifa} value={price} onChange={e => setPrice(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" placeholder="Ej: 50" />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-gray-700 mb-1">Periodo</label>
                                            <select
                                                value={pricePeriod}
                                                onChange={e => setPricePeriod(e.target.value)}
                                                className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border bg-white"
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
                                    <div>
                                        <label className="block text-sm font-bold text-gray-700 mb-1">Días y Horarios</label>
                                        <textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" placeholder="Ej: 2 días a la semana (Lunes y Miércoles)" />
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div>
                                        <label className="block text-sm font-bold text-gray-700 mb-1">Descripción</label>
                                        <textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" placeholder="Detalles de la promoción..." />
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-bold text-gray-700 mb-1">Código (Opcional)</label>
                                            <input type="text" value={discountCode} onChange={e => setDiscountCode(e.target.value.toUpperCase())} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border font-mono" placeholder="YOGA20" />
                                        </div>
                                        <div>
                                            <label className="block text-sm font-bold text-gray-700 mb-1">Descuento % (Opcional)</label>
                                            <input type="number" value={discountPercentage} onChange={e => setDiscountPercentage(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" placeholder="20" />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-sm font-bold text-gray-700 mb-1">Fecha Inicio <span className="text-gray-400 font-normal text-xs">(Opcional)</span></label>
                                            <input type="datetime-local" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" />
                                        </div>
                                        <div>
                                            <div className="flex justify-between items-center mb-1">
                                                <label className="block text-sm font-bold text-gray-700">Fecha Fin</label>
                                                <button type="button" onClick={() => setEndDate('')} className="text-xs text-indigo-600 hover:text-indigo-800 font-medium">Indefinida (Borrar)</button>
                                            </div>
                                            <input type="datetime-local" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full rounded-xl border-gray-200 focus:border-indigo-500 focus:ring-indigo-500 p-3 border" />
                                        </div>
                                    </div>
                                </>
                            )}

                            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl mt-4">
                                <div>
                                    <p className="text-sm font-bold text-gray-900">Estado</p>
                                    <p className="text-xs text-gray-500">{isActive ? (isTarifa ? 'Visible permanentemente en la web' : 'Visible en la web si está en fecha') : 'Borrador oculto'}</p>
                                </div>
                                <button type="button" onClick={() => setIsActive(!isActive)} className={`w-12 h-6 rounded-full transition-all relative ${isActive ? 'bg-indigo-600' : 'bg-gray-300'}`}>
                                    <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${isActive ? 'left-7' : 'left-1'}`} />
                                </button>
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-gray-700 mb-2 text-center">Imagen Promocional</label>
                                <div className="border-2 border-dashed border-gray-200 rounded-3xl p-8 hover:border-indigo-300 transition-colors group relative flex flex-col items-center">
                                    {previewUrl ? (
                                        <div className="relative w-full z-10">
                                            <img
                                                src={previewUrl}
                                                alt="Preview"
                                                className="w-full h-40 object-cover rounded-2xl cursor-pointer hover:opacity-80 transition-opacity"
                                                onClick={() => {
                                                    if (previewUrl && !previewUrl.startsWith('data:')) {
                                                        setImageSrc(previewUrl);
                                                        setIsCropModalOpen(true);
                                                    }
                                                }}
                                                title="Haz clic para volver a recortar esta imagen"
                                            />
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.preventDefault();
                                                    e.stopPropagation();
                                                    setPreviewUrl(null);
                                                    setSelectedFile(null);
                                                }}
                                                className="absolute -top-2 -right-2 z-20 bg-red-500 text-white p-1 rounded-full shadow-lg hover:bg-red-600"
                                                aria-label="Eliminar imagen"
                                            >
                                                <TrashIcon className="h-4 w-4" />
                                            </button>
                                        </div>
                                    ) : (
                                        <div className="relative w-full flex flex-col items-center">
                                            <PhotoIcon className="h-12 w-12 text-gray-300 group-hover:text-indigo-300 transition-colors mb-2" />
                                            <p className="text-sm text-gray-500">Haz clic para subir o arrastra una imagen</p>
                                            <input type="file" accept="image/*" onChange={handleFileChange} className="absolute inset-0 opacity-0 cursor-pointer" />
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="pt-2 flex gap-3">
                                <button type="button" onClick={handleCloseModal} className="flex-1 py-3 rounded-2xl border border-gray-200 text-gray-700 font-bold hover:bg-gray-50 transition-colors">Cancelar</button>
                                <button type="submit" className="flex-1 py-3 rounded-2xl bg-indigo-600 text-white font-bold hover:bg-indigo-500 shadow-lg shadow-indigo-100 transition-all active:scale-95"> {isSaving ? 'Guardando...' : editingItem ? 'Actualizar' : 'Crear'} </button>
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {/* Delete confirm */}
            {showDeleteConfirm && createPortal(
                <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm flex items-center justify-center z-[200] p-4">
                    <div className="bg-white rounded-3xl p-8 max-w-sm w-full text-center space-y-6">
                        <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto"><TrashIcon className="h-10 w-10 text-red-500" /></div>
                        <div>
                            <h3 className="text-xl font-bold text-gray-900">¿Eliminar promoción?</h3>
                            <p className="text-gray-500 mt-2">Esta acción no se puede deshacer.</p>
                        </div>
                        <div className="flex gap-4">
                            <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-3 rounded-2xl bg-gray-50 text-gray-700 font-bold hover:bg-gray-100 transition-colors">Cancelar</button>
                            <button onClick={handleDeleteConfirm} className="flex-1 py-3 rounded-2xl bg-red-500 text-white font-bold hover:bg-red-600 shadow-lg shadow-red-100 transition-all active:scale-95">Eliminar</button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}
