import React from "react";
import { useTranslation } from "react-i18next";
import { PWA_SHELL_LOCALES } from "@qozara/pwa-kit/shell";
import { SyncStatusBadge, type PwaUxSyncState } from "@qozara/pwa-kit/sync";
import { resolveProviderDiagnostic } from "@quozen/core";
import { useAutoSync } from "@/hooks/use-auto-sync";
import { useAppContext } from "@/context/app-context";

export const SyncTrigger: React.FC = () => {
    const { t, i18n } = useTranslation();
    const {
        isOnline = true,
        syncStatus = "idle",
        uxSyncState = "local",
        lastSyncTime = null,
        triggerSync,
        reconnectProvider,
    } = useAutoSync() ?? {};
    const { setSchemaErrorStatus } = useAppContext();

    const locale = i18n.language?.toLowerCase().startsWith("es") ? "es" : "en";
    const shellSync = PWA_SHELL_LOCALES[locale].sync;
    const badgeState = uxSyncState as PwaUxSyncState;
    const diagKey = resolveProviderDiagnostic(isOnline, true, syncStatus);

    return (
        <div className="relative flex items-center" data-testid="sync-status-widget">
            <SyncStatusBadge
                testId="button-sync-status-trigger"
                state={badgeState}
                isOnline={isOnline}
                hideWhenLocal={true}
                locale={locale}
                providerName={t("sync.providerName")}
                providerDiagnosticDetail={t(`sync.diagnostics.${diagKey}`)}
                lastSyncedAt={lastSyncTime}
                onForceSync={() => void triggerSync?.()}
                onReconnect={
                    syncStatus === "auth_failed" ? () => void reconnectProvider?.() : undefined
                }
                onRepair={
                    syncStatus === "corrupted" ? () => setSchemaErrorStatus("CORRUPTED") : undefined
                }
                onUpgrade={
                    syncStatus === "upgrade_required"
                        ? () => setSchemaErrorStatus("UPGRADE_REQUIRED")
                        : undefined
                }
                labels={{
                    ...shellSync,
                    inspectorTitle: t("sync.title"),
                    forceSyncNow: t("sync.forceSync"),
                    reconnect: t("sync.reconnect"),
                    repairAction: t("schemaRemediation.attemptRepair"),
                    upgradeAction: t("schemaRemediation.upgradeNow"),
                    states: {
                        ...shellSync.states,
                        [badgeState]: t(`sync.states.${badgeState}`),
                    },
                }}
            />
        </div>
    );
};
