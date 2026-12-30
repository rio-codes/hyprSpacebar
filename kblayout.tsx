import { createState } from "ags"
import { execAsync } from "ags/process"
import AstalHyprland from "gi://AstalHyprland?version=0.1"

const hyprland = AstalHyprland.get_default()

function layoutCode(): string {
    try {
        const devices = JSON.parse(hyprland.message("j/devices")) as {
            keyboards?: Array<{ main?: boolean; active_keymap?: string }>
        }
        const keyboards = devices.keyboards ?? []
        const keyboard = keyboards.find((item) => item.main) ?? keyboards[keyboards.length - 1]
        const name = keyboard?.active_keymap ?? "Unknown"
        const region = name.match(/\(([^)]+)\)/)?.[1]
        if (name.startsWith("English")) {
            return region ?? "US"
        }
        return region ?? name
    } catch (error) {
        console.error(error)
        return "Unknown"
    }
}

export function KbLayout(command: string) {
    const [code, setCode] = createState(layoutCode())
    hyprland.connect("keyboard-layout", () => {
        setCode(layoutCode())
    })

    return (
        <button
            class="kblayout"
            tooltipText="Switch keyboard layout"
            onClicked={() => {
                if (command.length === 0) {
                    return
                }
                execAsync(command)
                    .then(() => setCode(layoutCode()))
                    .catch((error: unknown) => console.error(error))
            }}
        >
            <label label={code} />
        </button>
    )
}
