import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { Avatar } from "@trizum/ui/Avatar";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { TileButton } from "@trizum/ui/TileButton";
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
import { Suspense, useRef } from "react";
import { toast } from "sonner";
import type { MediaFile } from "#src/models/media.ts";
import { TrizumSpinner } from "@trizum/ui/TrizumSpinner";

const logger = getLogger("components", "AvatarPicker");

interface AvatarPickerProps {
  value: MediaFile["id"] | null;
  name?: string;
  onChange: (avatarId: MediaFile["id"] | null) => void;
  className?: string;
  isUploading: boolean;
  onUploadingChange: (uploading: boolean) => void;
}

export function AvatarPicker({
  value,
  name,
  onChange,
  className,
  isUploading,
  onUploadingChange,
}: AvatarPickerProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const { createMediaFile } = useMediaFileActions();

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

    onUploadingChange(true);

    try {
      const [mediaFileId] = await createMediaFile(
        file,
        { type: "avatar" },
        compressionPresets.maximum,
      );

      onChange(mediaFileId);
      trackEvent("avatar_selected");
    } catch (error) {
      logger.error("Failed to upload avatar", {
        error,
        ...(error instanceof ImageProcessingError ? error.diagnostics : undefined),
      });
      toast.error(
        getImageUploadErrorMessage(error) ?? t`Failed to upload avatar. Please try again.`,
      );
    }

    onUploadingChange(false);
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
          <output
            aria-label={t`Uploading avatar...`}
            className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50"
          >
            <TrizumSpinner size={24} className="text-white" />
          </output>
        )}
        {value && (
          <IconButton
            icon="lucide.x"
            color="raised"
            className="absolute -top-1 -right-1 size-10"
            iconClassName="size-4"
            onPress={handleRemoveAvatar}
            isDisabled={isUploading}
            aria-label={t`Remove avatar`}
          />
        )}
      </div>

      <div className="flex h-32 w-max shrink-0 flex-col gap-2">
        <TileButton
          isDisabled={isUploading}
          onPress={() => void openCamera()}
          className="flex-1 flex-col gap-1.5 px-3 text-xs"
        >
          <Icon icon="lucide.camera" className="h-5 w-5" />
          <Trans>Take photo</Trans>
        </TileButton>

        <TileButton
          isDisabled={isUploading}
          onPress={openGallery}
          className="flex-1 flex-col gap-1.5 px-3 text-xs"
        >
          <Icon icon="lucide.image-up" className="h-5 w-5" />
          <Trans>Upload photo</Trans>
        </TileButton>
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
