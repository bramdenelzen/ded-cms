import styles from "./styles.module.css";

export interface FeaturesProps {
  items: { title: string; text: string }[];
}

export function Features({ items }: FeaturesProps) {
  return (
    <div className={`container ${styles.grid}`}>
      {items.map((item, i) => (
        <div className={styles.feature} key={i}>
          <h3 className={styles.title}>{item.title}</h3>
          {item.text && <p className={styles.text}>{item.text}</p>}
        </div>
      ))}
    </div>
  );
}
