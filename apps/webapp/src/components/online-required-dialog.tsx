import { useTranslation } from "react-i18next";
import { WifiOff } from "lucide-react";
import { OnlineRequiredDialog as SharedOnlineRequiredDialog } from "@qozara/pwa-kit/shell";

export interface OnlineRequiredDialogProps {
  isOpen?: boolean;
  open?: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: string;
  reasonParams?: Record<string, any>;
  customMessage?: string;
}

export function OnlineRequiredDialog({
  isOpen,
  open,
  onOpenChange,
  reason,
  reasonParams,
  customMessage,
}: OnlineRequiredDialogProps) {
  const { t } = useTranslation();
  const isDialogOpen = open !== undefined ? open : (isOpen ?? false);
  const description =
    customMessage ||
    (reason ? t(`offline.reasons.${reason}`, reasonParams) : t("offline.reasons.unhydratedGroup"));

  return (
    <SharedOnlineRequiredDialog
      isOpen={isDialogOpen}
      onClose={() => onOpenChange(false)}
      title={t("offline.requiredTitle")}
      description={description}
      icon={<WifiOff className="h-6 w-6 text-amber-600 dark:text-amber-400" />}
      labels={{
        title: t("offline.requiredTitle"),
        description,
        okButton: t("offline.gotIt"),
      }}
      testId="online-required-dialog"
    />
  );
}

export default OnlineRequiredDialog;
