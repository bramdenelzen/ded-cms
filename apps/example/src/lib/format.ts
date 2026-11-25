export function formatDate(iso: string | undefined | null): string {
  return iso ? new Date(iso).toLocaleDateString("en", { dateStyle: "long" }) : "";
}
