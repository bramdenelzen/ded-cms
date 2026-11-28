import "@/styles/site.css";

export const metadata = { robots: { index: false, follow: false } };

/**
 * Root layout for the editor canvas and gallery thumbnails.
 * It loads the site's CSS but not its header and footer, so previews show only the components.
 */
export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
