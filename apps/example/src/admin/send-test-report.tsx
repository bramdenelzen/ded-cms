"use client";

import { useTransition } from "react";
import { Button, useAdmin } from "@bramdenelzen/ded-cms/admin/ui";
import { sendTestReport } from "./actions";

/** A client part of the page: the admin's own confirm dialog and toast, around a server action. */
export function SendTestReport() {
  const { confirm, toast } = useAdmin();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="primary"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: "Send a test bug report?",
          message: "It lands in the Bug reports inbox like a real one.",
          confirmLabel: "Send report",
        });
        if (!ok) return;
        start(async () => {
          try {
            await sendTestReport();
            toast("Test report sent");
          } catch {
            toast("Couldn't send the report", { error: true });
          }
        });
      }}
    >
      Send test report
    </Button>
  );
}
