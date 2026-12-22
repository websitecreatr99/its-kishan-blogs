import { studioRoute } from "@/src/lib/blog-studio/route";
import { readJsonBody, str, oneOf } from "@/src/lib/blog-studio/http";
import { searchImages, selectProviderImage } from "@/src/lib/blog-studio/images";
import { IMAGE_PROVIDERS } from "@/src/lib/blog-studio/options";

export const dynamic = "force-dynamic";

/** GET /api/studio/images?provider=openverse&q=... - search free image providers. */
export const GET = studioRoute(async (request) => {
  const { searchParams } = new URL(request.url);
  const provider = oneOf(searchParams.get("provider"), IMAGE_PROVIDERS, { field: "Provider", fallback: "openverse" });
  const results = await searchImages(provider, searchParams.get("q"));
  return Response.json({ provider, results });
});

/** POST /api/studio/images { provider, id, slug } - download the chosen image into /public/blogs/studio. */
export const POST = studioRoute(async (request) => {
  const body = await readJsonBody(request);
  const provider = oneOf(body.provider, IMAGE_PROVIDERS, { field: "Provider" });
  const id = str(body.id, { field: "Image id", required: true, max: 100 });
  const image = await selectProviderImage(provider, id, str(body.slug, { field: "Slug", max: 120 }));
  return Response.json({ image });
});
