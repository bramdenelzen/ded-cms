/**
 * Every component marketers can use on this site.
 *
 * Each component lives in its own folder:
 *   component.tsx       the React component (no CMS code)
 *   styles.module.css   its styles (CSS Modules)
 *   definition.ts       the link to the CMS: name, fields, slots and preview examples
 *
 * To add one, create the folder and add its definition below.
 */
import { hero } from "./hero/definition";
import { section } from "./section/definition";
import { columns } from "./columns/definition";
import { text } from "./text/definition";
import { picture } from "./picture/definition";
import { features } from "./features/definition";
import { cta } from "./cta/definition";
import { faq } from "./faq/definition";
import { postList } from "./post-list/definition";
import { postHeader } from "./post-header/definition";
import { postBody } from "./post-body/definition";
import { siteHeader } from "./site-header/definition";
import { siteFooter } from "./site-footer/definition";

export const components = [siteHeader, siteFooter, hero, section, columns, text, picture, features, cta, faq, postList, postHeader, postBody];
