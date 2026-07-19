/**
 * White-label theme tokens (FR-LIC-002).
 * The entire UI, portal, and PDF reports read from these tokens —
 * renaming the product for a licensee is config, not code.
 */

export interface ThemeTokens {
  theme_id: string;
  product_name: string;
  product_suffix: string; // e.g. "Digital Twin Platform"
  vendor_name: string;
  logo_text: string; // wordmark fallback when no logo asset provided
  logo_light?: string;
  logo_dark?: string;
  favicon?: string;
  color_accent: string; // primary action / brand accent
  color_accent_dark: string;
  footer_legal: string;
  portal_domain: string;
}

export const IA_TWINCORE_THEME: ThemeTokens = {
  theme_id: 'ia-twincore',
  product_name: 'IA TwinCore',
  product_suffix: 'Digital Twin Platform',
  vendor_name: 'Intelligent Assist',
  logo_text: 'IA TwinCore',
  color_accent: '#0972d3',
  color_accent_dark: '#42b4ff',
  footer_legal:
    '© 2026 Intelligent Assist. IA TwinCore is a working product name; all brand strings are white-label configuration values.',
  portal_domain: 'developer.twincore.local',
};

export const NEUTRAL_CLIENT_THEME: ThemeTokens = {
  theme_id: 'neutral-client',
  product_name: 'Port Digital Twin',
  product_suffix: 'Operations Platform',
  vendor_name: 'Client Programme',
  logo_text: 'Port DT',
  color_accent: '#036163',
  color_accent_dark: '#2bb5ad',
  footer_legal: 'Operated under the client programme. Platform substrate: licensed digital twin template.',
  portal_domain: 'developer.client.local',
};
