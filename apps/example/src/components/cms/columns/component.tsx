import type { CSSProperties, ReactNode } from "react";
import styles from "./styles.module.css";

export interface ColumnsProps {
  ratio: "equal" | "wide-left" | "wide-right";
  left: ReactNode;
  right: ReactNode;
}

const TEMPLATE = { equal: "1fr 1fr", "wide-left": "2fr 1fr", "wide-right": "1fr 2fr" };

export function Columns({ ratio, left, right }: ColumnsProps) {
  return (
    <div className={styles.columns} style={{ "--cols": TEMPLATE[ratio] ?? TEMPLATE.equal } as CSSProperties}>
      <div>{left}</div>
      <div>{right}</div>
    </div>
  );
}
