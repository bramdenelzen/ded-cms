import { cms } from "@/cms";

// Renders published pages and collection entry pages, read from the database on each request.
export default cms.Page;
export const generateMetadata = cms.generateMetadata;
