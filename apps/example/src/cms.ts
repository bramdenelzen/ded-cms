import "server-only";
import { createCms } from "@bramdenelzen/ded-cms/server";
import config from "../cms.config";

/** The server side of the CMS for this site. */
export const cms = createCms(config);
