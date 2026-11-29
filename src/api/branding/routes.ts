import { z } from 'zod';
import { router, procedure } from '$shared/trpc/init';
import { gated } from '$api/_license';
import {
  listBrandings,
  getBranding,
  createBranding,
  updateBranding,
  deleteBranding,
  uploadBrandingImage,
  BRANDING_IMAGE_TYPES,
  MAX_BRANDING_BASE64_CHARS
} from './operations';
import { imageSourceFields, refuseAppSources } from '$api/_image-source';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const brandingInput = z.object({
  name: z.string().min(1).max(200),
  iconUrl: z.string().nullable().optional(),
  logoUrl: z.string().nullable().optional(),
  primaryColor: hexColor.optional(),
  accentColor: hexColor.optional(),
  primaryFontColor: hexColor.optional(),
  accentFontColor: hexColor.optional(),
  isDefault: z.boolean().optional()
});

// Creating and changing brandings is Remry Pro (src/api/_license.ts); listing them isn't.
export const brandingRouter = router({
  list: procedure
    .meta({ description: 'Lists brandings (colours, icon and logo used by the app and on printed docs). Remry Pro.' })
    .query(({ ctx }) => listBrandings(ctx.reg)),

  get: procedure
    .meta({ description: 'One branding by id.' })
    .input(z.object({ id: z.string() }))
    .query(({ ctx, input }) => getBranding(ctx.reg, input.id)),

  create: procedure
    .meta({ description: 'Creates a branding: colours as #rrggbb, optional icon and logo URLs, and whether it is the default. Remry Pro.' })
    .input(brandingInput)
    .mutation(({ ctx, input }) => gated(ctx, 'branding', () => createBranding(ctx.reg, input))),

  update: procedure
    .meta({ description: 'Changes a branding\'s name, colours, images or default flag. Remry Pro.' })
    .input(z.object({ id: z.string() }).merge(brandingInput.partial()))
    .mutation(({ ctx, input: { id, ...data } }) => gated(ctx, 'branding', () => updateBranding(ctx.reg, id, data))),

  delete: procedure
    .meta({ description: 'Deletes a branding. Remry Pro.' })
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => gated(ctx, 'branding', () => deleteBranding(ctx.reg, input.id))),

  uploadImage: procedure
    .meta({ description: "Uploads a branding's icon or logo and returns its key (then branding.update). Give one of path (an image file on the computer Remry runs on; best), url (http or https) or dataBase64 (a small image you already hold as data). PNG or JPEG, by its bytes; up to 3 MB. Remry Pro." })
    .input(z.object({
      brandingId: z.string(),
      type: z.enum(['icon', 'logo']),
      // With dataBase64, the type it's stored as (the app sends it); otherwise only a hint: the bytes decide.
      contentType: z.enum(BRANDING_IMAGE_TYPES).optional(),
      ...imageSourceFields(MAX_BRANDING_BASE64_CHARS)
    }))
    .mutation(({ ctx, input }) => gated(ctx, 'branding', () => {
      const surface = refuseAppSources(input, ctx.surface);
      if (!surface.ok) return Promise.resolve(surface);
      return uploadBrandingImage(ctx.reg, { brandingId: input.brandingId, type: input.type, contentType: input.contentType, source: input });
    }))
});
