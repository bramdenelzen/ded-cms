import "server-only";
import { createCms } from "@ded-cms/core/server";
import config from "../cms.config";

/** The server side of the CMS for this site. */
export const cms = createCms(config);
