import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"

import { exportNetworkConfig } from "@/api/generated/easyplane"
import { downloadTextFile } from "@/lib/download"
import { errorText } from "@/lib/error-text"

/** Downloads the network's settings as a file. It contains the network key. */
export function useExportNetwork(network: { id: string; networkName: string }) {
  const { t } = useTranslation()
  const [exporting, setExporting] = useState(false)
  const run = async () => {
    setExporting(true)
    try {
      const response = await exportNetworkConfig(network.id, { format: "toml" })
      downloadTextFile(
        `${network.networkName}.toml`,
        response.data.content,
        "application/toml;charset=utf-8"
      )
      toast.success(t("networks.actions.exported"))
    } catch (error) {
      toast.error(errorText(t, error))
    } finally {
      setExporting(false)
    }
  }
  return { exporting, exportConfig: () => void run() }
}
