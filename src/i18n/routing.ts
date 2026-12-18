import {defineRouting} from 'next-intl/routing';
import {createNavigation} from 'next-intl/navigation';
import {locales} from './locales';
export const routing = defineRouting({locales,defaultLocale:'en',localePrefix:'always',localeCookie:{maxAge:31536000}});
export const {Link,usePathname,useRouter} = createNavigation(routing);