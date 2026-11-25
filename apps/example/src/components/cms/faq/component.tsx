import styles from "./styles.module.css";

export interface FaqProps {
  items: { question: string; answer: string }[];
}

export function Faq({ items }: FaqProps) {
  return (
    <div className={`container ${styles.faq}`}>
      {items.map((item, i) => (
        <details className={styles.item} key={i}>
          <summary className={styles.question}>{item.question}</summary>
          {item.answer && <p className={styles.answer}>{item.answer}</p>}
        </details>
      ))}
    </div>
  );
}
