/**
 * The admin's UI kit, for custom admin pages (`admin.pages` in `cms.config.ts`):
 * `import { Page, PageHeader, Card, Table, Button } from "@bramdenelzen/ded-cms/admin/ui"`.
 *
 * Only what this file exports is public; `test/unit/admin-kit.test.tsx` locks the list, so a change
 * to it is always deliberate. Everything is styled with the semantic `--cms-*` variables.
 *
 * - Markup-only parts (Page, Card, Table, Input…) work in Server Components and client components.
 * - Interactive parts (Button with onClick, Switch, Dialog, useAdmin) need a "use client" file.
 *   A `<Button type="submit">` in a form with a server action works from a Server Component.
 */

export {
  Badge,
  Card,
  Empty,
  FormField,
  Grid,
  Input,
  Loading,
  Notice,
  Page,
  PageHeader,
  Row,
  Select,
  Stack,
  Stat,
  Table,
  Textarea,
  formatDate,
  type Gap,
  type Tone,
} from "./primitives";
export { Button, Dialog, Switch, type ButtonProps, type ConfirmOptions } from "./ui";
export { AdminLink, useAdmin, type AdminKit } from "./kit-client";
export type { AdminPageComponent, AdminPageDefinition, AdminPageProps, AdminRole, AdminUser } from "../shared/admin-pages";
