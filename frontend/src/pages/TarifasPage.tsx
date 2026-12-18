import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '../config';
import { useTranslation } from 'react-i18next';
import { CurrencyEuroIcon, SparklesIcon } from '@heroicons/react/24/outline';
import { getImageUrl } from '../utils/imageUtils';
import { formatPriceWithPeriod } from '../utils/priceUtils';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import BackButton from '../components/ui/BackButton';
import { Helmet } from 'react-helmet-async';

interface Tarifa {
    id: number;
    title: string;
    description: string;
    price: string;
    price_period?: string | null;
    image_url?: string;
    translations?: any;
}

const TarifasPage: React.FC = () => {
    const [tarifas, setTarifas] = useState<Tarifa[]>([]);
    const [loading, setLoading] = useState(true);
    const { t, i18n } = useTranslation();
    const currentLang = i18n.language.split('-')[0];
    const navigate = useNavigate();

    useEffect(() => {
        const fetchTarifas = async () => {
            try {
                const response = await fetch(`${API_BASE_URL}/api/promotions/tarifas`);
                if (response.ok) {
                    const data = await response.json();
                    setTarifas(data);
                }
            } catch (error) {
                console.error('Error fetching tarifas:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchTarifas();
    }, []);

    return (
        <div className="font-body text-bark min-h-screen flex flex-col">
            <Helmet>
                <title>{t('tarifas.title', 'Tarifas y Precios')} | Arunachala</title>
                <meta name="description" content={t('tarifas.subtitle', 'Consulta nuestros precios y planes de actividades.')} />
            </Helmet>

            <Header />

            <main className="flex-grow pt-8 md:pt-12 pb-16 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-full opacity-5 pointer-events-none">
                    <div className="absolute top-20 -left-24 w-96 h-96 bg-forest rounded-full blur-[120px]" />
                    <div className="absolute bottom-40 -right-24 w-96 h-96 bg-bark rounded-full blur-[120px]" />
                </div>

                <div className="max-w-4xl mx-auto px-6 relative z-10">
                    <div className="mb-3">
                        <BackButton />
                    </div>

                    <div className="text-center mb-8 md:mb-10">
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="inline-flex items-center gap-2 px-4 py-1.5 bg-forest/10 backdrop-blur-md rounded-full text-forest border border-forest/20 mb-4"
                        >
                            <CurrencyEuroIcon className="w-4 h-4" />
                            <span className="text-xs font-bold uppercase tracking-[0.2em]">{t('tarifas.label', 'Precios')}</span>
                        </motion.div>

                        <motion.h1
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="text-2xl sm:text-4xl md:text-5xl font-headers text-forest mb-3 uppercase tracking-widest leading-tight"
                        >
                            {t('tarifas.title', 'Nuestras Tarifas')}
                        </motion.h1>

                        <motion.p
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.1 }}
                            className="text-base md:text-lg text-bark/70 italic font-light max-w-2xl mx-auto leading-snug"
                        >
                            {t('tarifas.subtitle', 'Planes flexibles diseñados para adaptarse a tu ritmo y necesidades.')}
                        </motion.p>
                    </div>

                    {loading ? (
                        <div className="flex justify-center py-12">
                            <div className="w-10 h-10 border-4 border-forest/10 border-t-forest rounded-full animate-spin" />
                        </div>
                    ) : tarifas.length > 0 ? (
                        <div className="flex flex-col gap-3">
                            {tarifas.map((tarifa, idx) => {
                                const title = tarifa.translations?.[currentLang]?.title || tarifa.title;
                                const description = tarifa.translations?.[currentLang]?.description || tarifa.description;

                                return (
                                    <motion.div
                                        key={tarifa.id}
                                        initial={{ opacity: 0, y: 16 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: idx * 0.05 }}
                                        className="group bg-white rounded-2xl border border-gray-100 px-4 py-3.5 sm:px-5 sm:py-4 shadow-sm hover:shadow-md transition-all duration-300 flex items-center gap-3 sm:gap-4"
                                    >
                                        <div className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 bg-forest/5 rounded-full flex items-center justify-center group-hover:scale-105 transition-transform">
                                            {tarifa.image_url ? (
                                                <img src={getImageUrl(tarifa.image_url)} alt={title} className="w-7 h-7 object-contain" />
                                            ) : (
                                                <SparklesIcon className="w-5 h-5 text-forest/40" />
                                            )}
                                        </div>

                                        <div className="min-w-0 flex-grow text-left">
                                            <h3 className="text-lg sm:text-xl font-headers text-forest leading-snug">{title}</h3>
                                            {description && (
                                                <p className="text-sm sm:text-base text-bark/55 font-light italic leading-snug line-clamp-2 mt-0.5">{description}</p>
                                            )}
                                        </div>

                                        <span className="shrink-0 text-xl sm:text-2xl font-headers text-forest font-bold tracking-tight whitespace-nowrap">
                                            {formatPriceWithPeriod(tarifa.price, tarifa.price_period, t)}
                                        </span>
                                    </motion.div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="text-center py-12 bg-white/40 rounded-2xl border border-white/60 backdrop-blur-md">
                            <CurrencyEuroIcon className="w-12 h-12 text-bark/20 mx-auto mb-4" />
                            <p className="text-base text-bark/40 italic">Consulta con nosotros para conocer nuestras tarifas personalizadas.</p>
                        </div>
                    )}

                    <div className="mt-10 text-center">
                        <motion.button
                            initial={{ opacity: 0, y: 20 }}
                            whileInView={{ opacity: 1, y: 0 }}
                            viewport={{ once: true }}
                            onClick={() => navigate('/contacto')}
                            className="px-8 py-3 bg-forest text-white rounded-full font-bold uppercase tracking-widest hover:bg-bark transition-colors shadow-lg hover:shadow-xl hover:-translate-y-0.5 text-sm"
                        >
                            {t('menu.contact', 'Contactar')}
                        </motion.button>
                    </div>
                </div>
            </main>

            <Footer />
        </div>
    );
};

export default TarifasPage;
