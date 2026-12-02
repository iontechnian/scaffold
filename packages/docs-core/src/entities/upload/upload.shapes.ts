import { z } from "zod";
import { MEDIA_TYPES } from "../asset/media-type.js";

/** The most files one `request_upload` call takes (docs/suite/docs.md §4). */
export const MAX_FILES_PER_REQUEST = 20;

const uploadFile = z.object({
  filename: z
    .string()
    .min(1)
    .max(255)
    .describe('The file\'s name as it is on your disk, e.g. "shot-before.png" (no directory needed). It goes into the curl command and gives the media type when `media_type` is left out.'),
  media_type: z
    .string()
    .optional()
    .describe(`The file's type, one of ${MEDIA_TYPES.join(", ")}. Omit to take it from the filename's extension. The uploaded bytes are checked against it.`),
  size_bytes: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("The file's size in bytes, if you know it: a file over the server's limit is refused now rather than after it is sent."),
  title: z.string().min(1).max(300).optional().describe("Optional title shown instead of the filename."),
});

/** `request_upload` (MCP) and `POST /api/uploads`: one-time upload URLs for up to 20 files. */
export const requestUploadShape = {
  files: z
    .array(uploadFile)
    .min(1)
    .max(MAX_FILES_PER_REQUEST)
    .describe(`The files to upload, 1 to ${MAX_FILES_PER_REQUEST} per call (e.g. every screenshot of a test run at once).`),
};

/** `upload_file` (MCP over stdio only): a file the server can read from its own disk. */
export const uploadFileShape = {
  path: z
    .string()
    .min(1)
    .describe("The file's path on this machine: absolute, or relative to the directory the MCP server was started in (usually the project's root)."),
  media_type: z
    .string()
    .optional()
    .describe(`One of ${MEDIA_TYPES.join(", ")}. Omit to take it from the file's extension.`),
  title: z.string().min(1).max(300).optional().describe("Optional title shown instead of the filename."),
};

export type RequestUploadInput = z.infer<z.ZodObject<typeof requestUploadShape>>;
export type UploadFileInput = z.infer<z.ZodObject<typeof uploadFileShape>>;
