import type { ImageValue } from "@bramdenelzen/ded-cms";
import styles from "./styles.module.css";

export interface PictureProps {
  image: ImageValue | null;
  caption: string;
  rounded: boolean;
}

export function Picture({ image, caption, rounded }: PictureProps) {
  if (!image) return null;
  return (
    <figure className={`container ${styles.figure} ${rounded ? styles.rounded : ""}`}>
      <img src={image.url} alt={image.alt} width={image.width ?? undefined} height={image.height ?? undefined} />
      {caption && <figcaption className={styles.caption}>{caption}</figcaption>}
    </figure>
  );
}
