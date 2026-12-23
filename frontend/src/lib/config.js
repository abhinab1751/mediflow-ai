const overrides = (typeof window !== 'undefined' && window.MEDIFLOW_CONFIG) || {};

export const CONFIG = {
  apiBaseUrl: overrides.apiBaseUrl || import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000',
  keycloakUrl: overrides.keycloakUrl || import.meta.env.VITE_KEYCLOAK_URL || 'http://127.0.0.1:8080',
  keycloakRealm: overrides.keycloakRealm || import.meta.env.VITE_KEYCLOAK_REALM || 'mediflow',
  keycloakClientId: overrides.keycloakClientId || import.meta.env.VITE_KEYCLOAK_CLIENT_ID || 'mediflow-web',
  noticeVersion: '0.1-draft',
};

export function oidcEndpoint(path) {
  return `${CONFIG.keycloakUrl}/realms/${CONFIG.keycloakRealm}/protocol/openid-connect/${path}`;
}
