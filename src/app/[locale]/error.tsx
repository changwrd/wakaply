'use client';
import {useTranslations} from 'next-intl';
export default function ErrorPage({reset}:{reset:()=>void}){const t=useTranslations();return <section className="wrap page-section"><h1>{t('failure')}</h1><button className="button primary" onClick={reset}>{t('retry')}</button></section>}