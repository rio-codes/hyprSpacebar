import { createState } from "ags"
import { execAsync } from "ags/process"
import GLib from "gi://GLib?version=2.0"

export type WeatherSettings = {
    location: string
    key: string
    unit: string
}

function weatherIcon(condition: string): string {
    const text = condition.toLowerCase()
    if (text.includes("thunder")) {
        return "󰖓"
    }
    if (text.includes("snow")) {
        return "󰖘"
    }
    if (text.includes("rain") || text.includes("drizzle")) {
        return "󰖗"
    }
    if (text.includes("cloud") || text.includes("overcast")) {
        return "󰖐"
    }
    if (text.includes("clear") || text.includes("sun")) {
        return "󰖙"
    }
    return "󰖐"
}

function formatTemperature(celsius: number, unit: string): string {
    if (unit === "imperial") {
        return `${Math.round((celsius * 9) / 5 + 32)}°F`
    }
    return `${Math.round(celsius)}°C`
}

export function Weather(settings: WeatherSettings) {
    const [view, setView] = createState({ icon: "󰖐", label: "--" })

    const refresh = () => {
        if (settings.location.length === 0 || settings.key.length === 0) {
            return
        }
        const url =
            "https://api.weatherapi.com/v1/current.json?key=" +
            encodeURIComponent(settings.key) +
            "&q=" +
            encodeURIComponent(settings.location) +
            "&aqi=no"
        execAsync(`curl -fsS --max-time 8 ${url}`)
            .then((body) => {
                const data = JSON.parse(body) as {
                    current?: { temp_c?: number; condition?: { text?: string } }
                }
                const celsius = data.current?.temp_c
                const condition = data.current?.condition?.text ?? ""
                if (typeof celsius !== "number") {
                    return
                }
                setView({
                    icon: weatherIcon(condition),
                    label: formatTemperature(celsius, settings.unit),
                })
            })
            .catch((error: unknown) => console.error(error))
    }

    refresh()
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 600, () => {
        refresh()
        return GLib.SOURCE_CONTINUE
    })

    return (
        <box class="weather" spacing={6} tooltipText="Weather">
            <label label={view((item) => item.icon)} />
            <label label={view((item) => item.label)} />
        </box>
    )
}
