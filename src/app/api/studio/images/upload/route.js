import { studioRoute } from "@/src/lib/blog-studio/route";
import { StudioError } from "@/src/lib/blog-studio/http";
import { storeUploadedImage } from "@/src/lib/blog-studio/images";

export const dynamic = "force-dynamic";

/** POST /api/studio/images/upload (multipart: file, slug) - store the user's own image. */
export const POST = studioRoute(async (request) => {
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new StudioError("Upload must be multipart/form-data.");
  }
  const image = await storeUploadedImage(form.get("file"), String(form.get("slug") || "").slice(0, 120));
  return Response.json({ image });
});
