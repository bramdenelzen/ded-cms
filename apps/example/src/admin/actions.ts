"use server";

import { revalidatePath } from "next/cache";
import { cms } from "@/cms";

/**
 * Server actions are public endpoints: anyone can call them, whatever page they came from.
 * So each one checks the user itself, before doing anything.
 */
export async function sendTestReport() {
  await cms.requireUser("editor");
  await cms.createEntry("bug-reports", {
    summary: "Test report from the admin",
    page: "/test",
    browser: "ded-cms admin",
    stack: "",
  });
  revalidatePath("/admin/bug-overview");
}
