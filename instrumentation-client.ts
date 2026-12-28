import { navigationStarted } from "@/lib/progress";

// Next ovo zove na početku svakog prelaska: klik na link, router.push/replace
// i dugmad nazad/napred u pretraživaču
export function onRouterTransitionStart(url: string) {
  navigationStarted(url);
}
