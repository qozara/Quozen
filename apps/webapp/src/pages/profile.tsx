import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/context/auth-provider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { User as UserIcon, Settings, HelpCircle, LogOut, Mail, RefreshCw, AlertCircle, Coins, Globe, Zap, Key, Bot, Sun, Moon, Laptop } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTheme, ThemeMode } from "@/context/theme-context";
import { quozen } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/hooks/use-settings";
import { useGroups } from "@/hooks/use-groups";
import { useAutoSync } from "@/hooks/use-auto-sync";
import { usePwaUpdate } from "@/hooks/use-pwa-update";
import OnlineRequiredDialog from "@/components/online-required-dialog";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "react-i18next";
import React from "react";
import { useAiFeature } from "@/features/agent/AiFeatureContext";
import { AiProviderFactory, validateAndPrepareAiSettings } from "@quozen/ai-services";
import { getAuthToken, setAuthToken } from "@/lib/tokenStore";
import { AGENT_BRIDGE_LOCALES, AgentSetupWizard, useOptionalAgentBridge } from "@qozara/pwa-kit/agent-bridge";
import { SettingsSection } from "@qozara/pwa-kit/shell";

const POPULAR_CURRENCIES = [
  "USD", "EUR", "GBP", "JPY", "CAD", "AUD", "INR", "CNY", "BRL", "MXN", "ARS", "CHF"
];

const ALL_CURRENCY_CODES = [
  // North & South America, West Europe, Asia, Oceania (Curated)
  "ARS", "AUD", "BOB", "BRL", "CAD", "CHF", "CLP", "CNY", "COP", "DKK",
  "EUR", "FJD", "GBP", "GYD", "HKD", "IDR", "INR", "JPY", "KRW", "MXN",
  "MYR", "NOK", "NZD", "PEN", "PHP", "PYG", "SEK", "SGD", "SRD", "THB",
  "TWD", "USD", "UYU", "VES", "VND"
];

const OTHER_CURRENCIES = ALL_CURRENCY_CODES.filter(c => !POPULAR_CURRENCIES.includes(c));

const currencyLabelCache: Record<string, string> = {};

const getCurrencyLabel = (code: string) => {
  if (currencyLabelCache[code]) return currencyLabelCache[code];
  try {
    const formatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    const parts = formatter.formatToParts(0);
    const symbolPart = parts.find(p => p.type === 'currency');
    const symbol = symbolPart ? symbolPart.value : code;
    const label = `${code} (${symbol})`;
    currencyLabelCache[code] = label;
    return label;
  } catch (e) {
    currencyLabelCache[code] = code;
    return code;
  }
};

export default function Profile() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { settings, updateSettings, updateSettingsAsync } = useSettings();
  const { groups } = useGroups();
  const { t, i18n } = useTranslation();
  const agentBridge = useOptionalAgentBridge();
  const agentLocale = i18n.language?.toLowerCase().startsWith("es") ? "es" : "en";
  const { theme, systemTheme, setTheme } = useTheme();
  const {
    needRefresh,
    isChecking: isCheckingUpdate,
    isUpdating = false,
    checkForUpdates,
    applyUpdate,
  } = usePwaUpdate();
  const { } = useAiFeature();
  const [apiKey, setApiKey] = React.useState("");
  const [draftProvider, setDraftProvider] = React.useState(settings?.preferences?.aiProvider || "auto");
  const [draftOllamaUrl, setDraftOllamaUrl] = React.useState(settings?.preferences?.ollamaBaseUrl || "");
  const [draftOllamaModel, setDraftOllamaModel] = React.useState(settings?.preferences?.ollamaModel || "");
  const [draftByokProvider, setDraftByokProvider] = React.useState(settings?.preferences?.byokProvider || "google");
  const [draftEnableLocalAi, setDraftEnableLocalAi] = React.useState(settings?.preferences?.enableLocalAi ?? false);
  const [isAiDirty, setIsAiDirty] = React.useState(false);
  const [isVerifying, setIsVerifying] = React.useState(false);
  const [isOnlineRequiredOpen, setIsOnlineRequiredOpen] = React.useState(false);

  let autoSync: any;
  try {
    autoSync = useAutoSync();
  } catch {
    // Fallback for tests without AutoSyncProvider
  }
  const isOnline = autoSync?.isOnline ?? (typeof navigator !== "undefined" ? navigator.onLine !== false : true);

  React.useEffect(() => {
    if (!isAiDirty && settings?.preferences) {
      setDraftProvider(settings.preferences.aiProvider || "auto");
      setDraftOllamaUrl(settings.preferences.ollamaBaseUrl || "");
      setDraftOllamaModel(settings.preferences.ollamaModel || "");
      setDraftByokProvider(settings.preferences.byokProvider || "google");
      setDraftEnableLocalAi(settings.preferences.enableLocalAi ?? false);
    }
  }, [
    isAiDirty,
    settings?.preferences?.aiProvider,
    settings?.preferences?.ollamaBaseUrl,
    settings?.preferences?.ollamaModel,
    settings?.preferences?.byokProvider,
    settings?.preferences?.enableLocalAi
  ]);

  const reconcileMutation = useMutation({
    mutationFn: async () => {
      return await quozen.groups.reconcileGroups();
    },
    onSuccess: (newSettings) => {
      queryClient.setQueryData(["drive", "settings", user?.email], newSettings);
      toast({
        title: t("common.success"),
        description: t("profile.reconcileDesc"),
      });
    },
    onError: (_error) => {
      toast({
        title: t("profile.scanFailed"),
        description: t("profile.scanFailedDesc"),
        variant: "destructive"
      });
    }
  });

  const handleCurrencyChange = (currency: string) => {
    if (settings) {
      updateSettings({
        ...settings,
        preferences: {
          ...settings.preferences,
          defaultCurrency: currency
        }
      });
    }
  };

  const handleLanguageChange = (locale: string) => {
    if (settings) {
      // cast to expected union type
      const validLocale = (locale === "en" || locale === "es" || locale === "system") ? locale : "system";

      updateSettings({
        ...settings,
        preferences: {
          ...settings.preferences,
          locale: validLocale
        }
      });
      // Side effect handled by useSettings hook
    }
  };

  const handleThemeChange = (newTheme: ThemeMode) => {
    setTheme(newTheme);
  };

  const handleLogout = () => {
    logout();
  };

  const handleSaveAiSettings = async () => {
    if (!settings) return;
    setIsVerifying(true);

    try {
      const { settings: preparedAi, isReachable } = await validateAndPrepareAiSettings({
        providerPreference: draftProvider,
        enableLocalAi: draftEnableLocalAi,
        rawApiKey: draftProvider === 'byok' ? apiKey : undefined,
        existingEncryptedApiKey: settings.encryptedApiKey,
        byokProvider: draftByokProvider || 'google',
        ollamaBaseUrl: draftOllamaUrl || import.meta.env.VITE_OLLAMA_URL || 'http://localhost:11434/api',
        ollamaModel: draftOllamaModel || import.meta.env.VITE_OLLAMA_MODEL || 'qwen2.5:0.5b',
        proxyUrl: import.meta.env.VITE_AI_PROXY_URL || 'http://localhost:8788',
        getAuthToken: getAuthToken as any,
      });

      const newSettings = {
        ...settings,
        encryptedApiKey: preparedAi.encryptedApiKey,
        preferences: {
          ...settings.preferences,
          aiProvider: preparedAi.providerPreference as any,
          ollamaBaseUrl: draftOllamaUrl,
          ollamaModel: draftOllamaModel,
          byokProvider: preparedAi.byokProvider,
          enableLocalAi: preparedAi.enableLocalAi
        }
      };

      await updateSettingsAsync(newSettings);
      setIsAiDirty(false);

      if (draftProvider === 'byok' && apiKey.trim()) {
        setApiKey("");
      }

      if (!isReachable) {
        toast({
          title: t("common.error"),
          description: "Settings saved, but provider is unreachable.",
          variant: "destructive"
        });
      }
    } catch (error: any) {
      console.error(error);
      toast({
        title: t("common.error"),
        description: error.message || "Failed to save settings.",
        variant: "destructive"
      });
    } finally {
      setIsVerifying(false);
    }
  };

  if (!user) {
    return (
      <div className="mx-4 mt-4" data-testid="profile-loading">
        <div className="text-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-2">{t("common.loading")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-4 mt-4 space-y-6 pb-8" data-testid="profile-view">
      {/* Profile Header */}
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center space-x-4">
            <div className="w-16 h-16 bg-primary rounded-full flex items-center justify-center overflow-hidden">
              {user.picture ? (
                <img src={user.picture} alt={user.name} className="w-full h-full object-cover" />
              ) : (
                <UserIcon className="w-8 h-8 text-primary-foreground" />
              )}
            </div>
            <div className="flex-1">
              <h2 className="text-xl font-bold text-foreground" data-testid="text-user-name">
                {user.name}
              </h2>
              <p className="text-muted-foreground" data-testid="text-user-email">
                {user.email}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-bold text-foreground" data-testid="text-group-count">
              {groups.length}
            </div>
            <p className="text-sm text-muted-foreground">{t("profile.activeGroups")}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <div className="text-2xl font-bold text-foreground">
              {settings?.preferences?.defaultCurrency || "USD"}
            </div>
            <p className="text-sm text-muted-foreground">{t("profile.currency")}</p>
          </CardContent>
        </Card>
      </div>

      {/* Preferences & Data */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center">
            <Settings className="w-5 h-5 mr-2" />
            {t("profile.preferences")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">

          {/* Currency */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Coins className="w-4 h-4 text-muted-foreground" />
              {t("profile.currency")}
            </Label>
            <Select
              value={settings?.preferences?.defaultCurrency || "USD"}
              onValueChange={handleCurrencyChange}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select currency" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>{t("profile.popularCurrencies")}</SelectLabel>
                  {POPULAR_CURRENCIES.map(code => (
                    <SelectItem key={code} value={code}>{getCurrencyLabel(code)}</SelectItem>
                  ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel>{t("profile.allCurrencies")}</SelectLabel>
                  {OTHER_CURRENCIES.map(code => (
                    <SelectItem key={code} value={code}>{getCurrencyLabel(code)}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {/* Language */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-muted-foreground" />
              {t("profile.language")}
            </Label>
            <Select
              value={settings?.preferences?.locale || "system"}
              onValueChange={handleLanguageChange}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("profile.selectLanguage")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">System (Auto)</SelectItem>
                <SelectItem value="en">English (US)</SelectItem>
                <SelectItem value="es">Español (LatAm)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Theme */}
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Sun className="w-4 h-4 text-muted-foreground" />
              {t("profile.theme")}
            </Label>
            <div
              className="grid grid-cols-3 gap-2 p-1 bg-muted/60 rounded-xl border border-border"
              role="radiogroup"
              aria-label={t("profile.theme")}
            >
              <button
                type="button"
                role="radio"
                aria-checked={theme === "system"}
                aria-pressed={theme === "system"}
                data-testid="theme-option-system"
                onClick={() => handleThemeChange("system")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-medium transition-all",
                  theme === "system"
                    ? "bg-background text-foreground shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Laptop className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {t("profile.themeSystem", {
                    resolved: systemTheme === "dark" ? t("profile.themeDark") : t("profile.themeLight")
                  })}
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={theme === "light"}
                aria-pressed={theme === "light"}
                data-testid="theme-option-light"
                onClick={() => handleThemeChange("light")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-medium transition-all",
                  theme === "light"
                    ? "bg-background text-foreground shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Sun className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("profile.themeLight")}</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={theme === "dark"}
                aria-pressed={theme === "dark"}
                data-testid="theme-option-dark"
                onClick={() => handleThemeChange("dark")}
                className={cn(
                  "flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-medium transition-all",
                  theme === "dark"
                    ? "bg-background text-foreground shadow-sm font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Moon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t("profile.themeDark")}</span>
              </button>
            </div>
          </div>

          <Separator />

          {/* Sync */}
          <div className="space-y-2">
            <h4 className="text-sm font-medium">{t("profile.reconcile")}</h4>
            <p className="text-xs text-muted-foreground">
              {t("profile.reconcileDesc")}
            </p>
            <Button
              variant="outline"
              className="w-full justify-start"
              onClick={() => {
                if (!isOnline) {
                  setIsOnlineRequiredOpen(true);
                  return;
                }
                reconcileMutation.mutate();
              }}
              disabled={reconcileMutation.isPending}
              data-testid="button-reconcile"
            >
              <RefreshCw className={`w-4 h-4 mr-3 ${reconcileMutation.isPending ? 'animate-spin' : ''}`} />
              {reconcileMutation.isPending ? t("profile.scanning") : t("profile.scan")}
            </Button>
          </div>

          <Separator />

          <div className="space-y-2">
            <h4 className="text-sm font-medium">{t("profile.troubleshoot")}</h4>
            <Button
              variant="ghost"
              className="w-full justify-start text-destructive hover:text-destructive"
              onClick={() => {
                setAuthToken(null);
                localStorage.removeItem("quozen_user_profile");
                window.location.reload();
              }}
            >
              <AlertCircle className="w-4 h-4 mr-3" />
              {t("profile.forceLogin")}
            </Button>
          </div>

        </CardContent>
      </Card>

      {/* Assistant */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center">
            <Zap className="w-5 h-5 mr-2 text-primary" />
            {t("profile.aiAssistant")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-muted-foreground" />
                {t("profile.aiProvider")}
              </Label>
              <Select
                value={draftProvider}
                onValueChange={(value) => {
                  setDraftProvider(value as any);
                  setIsAiDirty(true);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select provider" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">{t("profile.aiAuto")}</SelectItem>
                  <SelectItem value="cloud">{t("profile.aiCloud")}</SelectItem>
                  <SelectItem value="byok">{t("profile.aiByok")}</SelectItem>
                  <SelectItem value="local-browser">{t("profile.aiLocal")}</SelectItem>
                  <SelectItem value="local">Local Ollama</SelectItem>
                  <SelectItem value="disabled">{t("profile.aiDisabled")}</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t("profile.aiProviderDesc")}
              </p>
              {AiProviderFactory.getSetupMessage(draftProvider, { ollamaModel: draftOllamaModel || import.meta.env.VITE_OLLAMA_MODEL || "qwen2.5:0.5b" }) && (
                <p className="text-xs font-medium text-amber-600 mt-2 bg-amber-50 p-2 rounded border border-amber-100 italic">
                  {AiProviderFactory.getSetupMessage(draftProvider, { ollamaModel: draftOllamaModel || import.meta.env.VITE_OLLAMA_MODEL || "qwen2.5:0.5b" })}
                </p>
              )}
            </div>

            {draftProvider === 'local' && !draftEnableLocalAi && (
              <p className="text-xs font-medium text-amber-700 bg-amber-50 p-2 rounded border border-amber-200" data-testid="warning-local-ai-disabled">
                {t("profile.localAiDisabledWarning")}
              </p>
            )}

            {draftProvider === 'byok' && (
              <div className="space-y-4 animate-in fade-in slide-in-from-top-1">
                <div className="space-y-2">
                  <Label className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-muted-foreground" />
                    AI Provider Service
                  </Label>
                  <Select
                    value={draftByokProvider}
                    onValueChange={(value) => {
                      setDraftByokProvider(value);
                      setIsAiDirty(true);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select provider" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="google">Google (Gemini)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="flex items-center gap-2">
                    <Key className="w-4 h-4 text-muted-foreground" />
                    {t("profile.apiKey")}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      type="password"
                      placeholder="sk-..."
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setIsAiDirty(true);
                      }}
                      className="flex-1"
                    />
                  </div>
                </div>
              </div>
            )}

            {draftProvider === 'local' && (
              <div className="space-y-4 animate-in fade-in slide-in-from-top-1">
                <div className="space-y-2">
                  <Label>Ollama Base URL</Label>
                  <Input
                    type="text"
                    placeholder={import.meta.env.VITE_OLLAMA_URL || "http://localhost:11434/api"}
                    value={draftOllamaUrl}
                    onChange={(e) => {
                      setDraftOllamaUrl(e.target.value);
                      setIsAiDirty(true);
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Ollama Model</Label>
                  <Input
                    type="text"
                    placeholder={import.meta.env.VITE_OLLAMA_MODEL || "qwen2.5:0.5b"}
                    value={draftOllamaModel}
                    onChange={(e) => {
                      setDraftOllamaModel(e.target.value);
                      setIsAiDirty(true);
                    }}
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border p-3 shadow-xs">
              <div className="space-y-0.5 pr-2">
                <Label htmlFor="enable-local-ai" className="text-sm font-medium">
                  {t("profile.enableLocalAi")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t("profile.enableLocalAiDesc")}
                </p>
              </div>
              <Switch
                id="enable-local-ai"
                data-testid="switch-enable-local-ai"
                checked={draftEnableLocalAi}
                onCheckedChange={(checked) => {
                  setDraftEnableLocalAi(checked);
                  setIsAiDirty(true);
                }}
              />
            </div>

            <Button className="w-full" onClick={handleSaveAiSettings} disabled={isVerifying}>
              {isVerifying ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : null}
              {t("common.save")} AI Settings
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* External AI Agents & Shortcuts */}
      {agentBridge && (
        <SettingsSection
          collapsible
          defaultOpen={false}
          title={t("agentBridge.title")}
          icon={<Bot className="w-4 h-4 text-primary" />}
          testId="agent-bridge-section"
        >
          <AgentSetupWizard
            labels={AGENT_BRIDGE_LOCALES[agentLocale]}
            showDiagnostics={false}
          />
        </SettingsSection>
      )}

      {/* Support */}
      <Card>
        <CardContent className="p-4">
          <h3 className="font-semibold text-foreground mb-4">{t("profile.support")}</h3>
          <div className="space-y-2">
            <Button
              variant="ghost"
              className="w-full justify-start"
              data-testid="button-help"
              onClick={() => {
                const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL;
                if (supportEmail) window.location.href = `mailto:${supportEmail}`;
              }}
            >
              <HelpCircle className="w-4 h-4 mr-3" />
              {t("profile.help")}
            </Button>
            <Button
              variant="ghost"
              className="w-full justify-start"
              data-testid="button-contact"
              onClick={() => {
                const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL;
                if (supportEmail) window.location.href = `mailto:${supportEmail}`;
              }}
            >
              <Mail className="w-4 h-4 mr-3" />
              {t("profile.contact")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Sign Out */}
      <Card>
        <CardContent className="p-4">
          <Button
            variant="ghost"
            className="w-full justify-start text-destructive hover:text-destructive"
            data-testid="button-sign-out"
            onClick={handleLogout}
          >
            <LogOut className="w-4 h-4 mr-3" />
            {t("profile.signOut")}
          </Button>
        </CardContent>
      </Card>

      <div className="text-center text-xs text-muted-foreground py-4 space-y-1">
        <div className="flex items-center justify-center gap-2">
          <p>Quozen version ({__COMMIT_HASH__})</p>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => void (needRefresh ? applyUpdate() : checkForUpdates())}
            disabled={isCheckingUpdate || isUpdating}
            data-testid="button-check-updates"
          >
            <RefreshCw className={`w-3 h-3 mr-1 ${(isCheckingUpdate || isUpdating) ? "animate-spin" : ""}`} />
            {isCheckingUpdate
              ? t("pwa.checkingForUpdates")
              : needRefresh
                ? t("pwa.reload")
                : t("pwa.checkForUpdates")}
          </Button>
        </div>
        <p>Decentralized Expense Sharing</p>
      </div>

      <OnlineRequiredDialog
        isOpen={isOnlineRequiredOpen}
        onOpenChange={setIsOnlineRequiredOpen}
        reason="reconcileGroups"
      />
    </div>
  );
}
