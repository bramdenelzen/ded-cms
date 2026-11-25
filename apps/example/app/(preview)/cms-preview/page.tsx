import { Preview } from "./preview";

export const metadata = { robots: { index: false, follow: false } };

/** The editor's live canvas and the gallery thumbnails render here, inside the site layout and CSS. */
export default function PreviewPage() {
  return <Preview />;
}
