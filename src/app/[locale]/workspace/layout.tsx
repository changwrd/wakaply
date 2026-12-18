import type {ReactNode} from 'react';
import {notFound} from 'next/navigation';
import {setRequestLocale} from 'next-intl/server';
import {isLocale} from '@/i18n/locales';
import {WorkspaceNav} from '@/phase2/workspace-nav';
import {workspaceIdentity,workspaceIsAdmin} from '@/phase2/workspace-data';
export const dynamic='force-dynamic';
export const metadata={robots:{index:false,follow:false}};
export default async function Layout({children,params}:{children:ReactNode;params:Promise<{locale:string}>}){
 const {locale}=await params;if(!isLocale(locale))notFound();setRequestLocale(locale);
 const user=await workspaceIdentity(locale);
 if(!user)return children;
 return <div className="wrap workspace-shell"><WorkspaceNav locale={locale} admin={await workspaceIsAdmin(user)}/><div className="workspace-main">{children}</div></div>;
}