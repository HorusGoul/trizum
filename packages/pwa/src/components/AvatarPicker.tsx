import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { Avatar } from "@trizum/ui/Avatar";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { Skeleton } from "@trizum/ui/Skeleton";
import { getImageUploadErrorMessage, useMediaFileActions } from "#src/hooks/useMediaFileActions.js";
import { useMediaFile } from "#src/hooks/useMediaFile.js";
import {
  compressionPresets,
  ImageProcessingError,
  imageCaptureAccept,
  imageUploadAccept,
  isSupportedImageFile,
} from "#src/lib/imageCompression.js";
import {
  getNativeCameraCaptureFile,
  isNativeCameraCancel,
  shouldUseNativeCameraCapture,
} from "#src/lib/nativeCamera.ts";
import { getLogger } from "#src/lib/log.ts";
import { Suspense, useRef, useState } from "react";
import { toast } from "sonner";
import type { MediaFile } from "#src/models/media.ts";
import { TrizumSpinner } from "@trizum/ui/TrizumSpinner";

const logger = getLogger("components", "AvatarPicker");

interface AvatarPickerProps {
  value: MediaFile["id"] | null;
  name?: string;
  onChange: (avatarId: MediaFile["id"] | null) => void;
  className?: string;
}

export function AvatarPicker({ value, name, onChange, className }: AvatarPickerProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const { createMediaFile } = useMediaFileActions();
  const [isUploading, setIsUploading] = useState(false);

  async function updateAvatarFromFile(file: File) {
    if (!file) return;

    // Validate file type
    if (!isSupportedImageFile(file)) {
      toast.error(t`Please select an image file`);

      return;
    }

    // Validate file size (max 10MB)
    const maxSize = 10 * 1024 * 1024; // 10MB

    if (file.size > maxSize) {
      toast.error(t`Image must be smaller than 10MB`);

      return;
    }

    setIsUploading(true);
    const toastId = toast.loading(t`Uploading avatar...`);

    try {
      const [mediaFileId] = await createMediaFile(
        file,
        { type: "avatar" },
        compressionPresets.maximum,
      );

      // Pass the media file ID directly
      onChange(mediaFileId);
      trackEvent("avatar_selected");

      toast.dismiss(toastId);
      toast.success(t`Avatar updated successfully`);
    } catch (error) {
      logger.error("Failed to upload avatar", {
        error,
        ...(error instanceof ImageProcessingError ? error.diagnostics : undefined),
      });
      toast.dismiss(toastId);
      toast.error(
        getImageUploadErrorMessage(error) ?? t`Failed to upload avatar. Please try again.`,
      );
    }

    setIsUploading(false);
  }

  async function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) return;

    await updateAvatarFromFile(file).finally(() => {
      // Reset the input value to allow selecting the same file again
      event.target.value = "";
    });
  }

  function handleRemoveAvatar() {
    onChange(null);
    trackEvent("avatar_removed");
    toast.success(t`Avatar removed`);
  }

  async function openCamera() {
    if (!shouldUseNativeCameraCapture()) {
      cameraInputRef.current?.click();

      return;
    }

    let file: File;

    try {
      file = await getNativeCameraCaptureFile();
    } catch (error) {
      if (!isNativeCameraCancel(error)) {
        logger.error("Failed to capture avatar", { error });
        toast.error(t`Failed to access camera`);
      }

      return;
    }

    await updateAvatarFromFile(file);
  }

  function openGallery() {
    galleryInputRef.current?.click();
  }

  return (
    <div className={`flex items-center gap-4 ${className || ""}`}>
      <div className="relative">
        {value ? (
          <Suspense fallback={<Skeleton className="h-32 w-32 rounded-full" />}>
            <AvatarWithImage avatarId={value} name={name} />
          </Suspense>
        ) : (
          <Avatar url={undefined} name={name} className="h-32 w-32 text-lg" />
        )}
        {isUploading && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50">
            <TrizumSpinner size={24} className="text-white" />
          </div>
        )}
        {value && (
          <Button
            color="transparent"
            className="shadow-raised absolute top-1 right-1 h-auto w-auto rounded-full bg-(--surface-overlay-fill) p-1 text-neutral-950 hover:bg-neutral-100 dark:bg-(--surface-overlay-fill) dark:text-neutral-50 dark:hover:bg-neutral-700"
            onPress={handleRemoveAvatar}
            isDisabled={isUploading}
            aria-label={t`Remove avatar`}
          >
            <Icon icon="lucide.x" className="h-4 w-4" />
          </Button>
        )}
      </div>

      <div className="flex h-32 w-max shrink-0 flex-col gap-2">
        <Button
          onPress={() => void openCamera()}
          color="neutral"
          className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl px-3 text-xs"
        >
          <Icon icon="lucide.camera" className="h-5 w-5" />
          <Trans>Take photo</Trans>
        </Button>

        <Button
          onPress={openGallery}
          color="neutral"
          className="flex flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl px-3 text-xs"
        >
          <Icon icon="lucide.image-up" className="h-5 w-5" />
          <Trans>Upload photo</Trans>
        </Button>
      </div>

      <input
        type="file"
        aria-label={t`Take photo`}
        className="sr-only"
        accept={imageCaptureAccept}
        capture="environment"
        multiple={false}
        onChange={(event) => void onFileChange(event)}
        ref={cameraInputRef}
        hidden={true}
      />

      <input
        type="file"
        aria-label={t`Upload photo`}
        className="sr-only"
        accept={imageUploadAccept}
        multiple={false}
        onChange={(event) => void onFileChange(event)}
        ref={galleryInputRef}
        hidden={true}
      />
    </div>
  );
}

interface AvatarWithImageProps {
  avatarId: MediaFile["id"];
  name?: string;
}

function AvatarWithImage({ avatarId, name }: AvatarWithImageProps) {
  const { url } = useMediaFile(avatarId);

  return <Avatar url={url} name={name} className="h-32 w-32 text-lg" />;
}
