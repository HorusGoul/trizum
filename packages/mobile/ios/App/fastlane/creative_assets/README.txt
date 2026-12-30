Selected App Store creative assets

The manifest.json file selects the exact reviewed files that the next full App Store release will upload and attach. Both locales use the same text-free ski gondola header and search image.

Draft generation, preview, validation, and selection commands: packages/screenshots/docs/creative-assets.md

The headers are 3840x1646, 20 seconds, 60 fps, silent H.264. Their poster timecode is 00:00:10:48. PNG posters are local references; Apple generates the actual video poster from that timecode.

The search images are 1920x1280 RGB PNGs without alpha. Generation writes ignored review drafts. Only an explicit creative:prepare command changes these selected files and manifest. Merge alone does not upload or publish artwork.
