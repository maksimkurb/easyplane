import { Suspense, lazy } from "react"
import { Redirect, Route, Switch } from "wouter"

import { useAuth } from "@/auth/auth-context"
import { LoginPage } from "@/auth/login-page"
import { AppShell } from "@/components/layout/app-shell"
import { AppSkeleton } from "@/components/layout/app-skeleton"
import { AuditPage } from "@/pages/audit-page"
import { DeviceDetailPage } from "@/pages/device-detail-page"
import { DeviceNetworkPage } from "@/pages/device-network-page"
import { DevicesPage } from "@/pages/devices-page"
import { LegacyTopologyRedirect } from "@/pages/legacy-topology-redirect"
import { NetworkAccessExpertPage } from "@/pages/network-access-expert-page"
import { NetworkAccessPage } from "@/pages/network-access-page"
import { NetworkDevicesPage } from "@/pages/network-devices-page"
import { NetworkImportPage } from "@/pages/network-import-page"
import { NetworkSettingsPage } from "@/pages/network-settings-page"
import { NetworksPage } from "@/pages/networks-page"
import { PendingPage } from "@/pages/pending-page"
import { PhoneQrPage } from "@/pages/phone-qr-page"

// The map pulls in @xyflow/react; load it only when a map is opened so the
// rest of the panel keeps its small bundle.
const NetworkMapPage = lazy(() =>
  import("@/pages/network-map-page").then((module) => ({
    default: module.NetworkMapPage,
  }))
)

function App() {
  return (
    <AppShell>
      <Suspense fallback={<AppSkeleton />}>
        <Switch>
          <Route path="/">
            <Redirect to="/networks" />
          </Route>
          <Route component={NetworksPage} path="/networks" />
          <Route component={NetworkImportPage} path="/networks/import" />
          <Route path="/networks/:id/map">
            {(params) => <NetworkMapPage networkId={params.id ?? ""} />}
          </Route>
          <Route path="/networks/:id/routes">
            {(params) => (
              <Redirect to={`/networks/${params.id ?? ""}`} />
            )}
          </Route>
          <Route path="/networks/:id/access/expert">
            {(params) => (
              <NetworkAccessExpertPage networkId={params.id ?? ""} />
            )}
          </Route>
          <Route path="/networks/:id/access">
            {(params) => <NetworkAccessPage networkId={params.id ?? ""} />}
          </Route>
          <Route path="/networks/:id/settings/:section?">
            {(params) => (
              <NetworkSettingsPage
                networkId={params.id ?? ""}
                section={params.section}
              />
            )}
          </Route>
          <Route path="/networks/:id/policy">
            {(params) => (
              <Redirect to={`/networks/${params.id ?? ""}/access`} />
            )}
          </Route>
          <Route path="/networks/:id">
            {(params) => <NetworkDevicesPage networkId={params.id ?? ""} />}
          </Route>
          <Route component={LegacyTopologyRedirect} path="/topology" />
          <Route path="/devices">
            <DevicesPage />
          </Route>
          <Route path="/devices/wg/:id">
            {(params) => <PhoneQrPage clientId={params.id ?? ""} />}
          </Route>
          <Route component={DeviceNetworkPage} path="/devices/:id/network" />
          <Route component={DeviceDetailPage} path="/devices/:id" />
          <Route component={PendingPage} path="/pending" />
          <Route component={AuditPage} path="/audit" />
          <Route>
            <Redirect to="/networks" />
          </Route>
        </Switch>
      </Suspense>
    </AppShell>
  )
}

export function AuthenticatedRoot() {
  const { me, loading } = useAuth()

  if (loading) {
    return <AppSkeleton />
  }
  if (!me) return <LoginPage />
  return <App />
}

export default App
