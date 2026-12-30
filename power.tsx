import { createState } from "ags"
import { execAsync } from "ags/process"
import { Astal, Gdk } from "ags/gtk3"
import app from "ags/gtk3/app"

export type PowerCommands = {
    sleep: string
    reboot: string
    logout: string
    shutdown: string
}

function run(command: string, close: () => void) {
    execAsync(command).catch((error: unknown) => console.error(error))
    close()
}

export function createPower(commands: PowerCommands) {
    const [open, setOpen] = createState(false)
    const close = () => setOpen(false)
    const actions = [
        ["Sleep", commands.sleep],
        ["Reboot", commands.reboot],
        ["Logout", commands.logout],
        ["Shutdown", commands.shutdown],
    ] as const

    const button = (
        <button class="power" tooltipText="Power" onClicked={() => setOpen((value) => !value)}>
            <label label="" />
        </button>
    )

    const menu = (
        <window
            name="powermenu"
            application={app}
            class="power-menu"
            visible={open}
            layer={Astal.Layer.TOP}
            exclusivity={Astal.Exclusivity.IGNORE}
            anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.RIGHT}
            marginTop={40}
            marginRight={8}
            keymode={Astal.Keymode.ON_DEMAND}
            onKeyPressEvent={(_self, event) => {
                if (event.get_keyval()[1] === Gdk.KEY_Escape) {
                    close()
                }
            }}
        >
            <box class="power-menu" vertical spacing={6}>
                {actions.map(([label, command]) => (
                    <button class="dash-item" onClicked={() => run(command, close)}>
                        <label label={label} />
                    </button>
                ))}
                <button class="dash-item" onClicked={close}>
                    <label label="Cancel" />
                </button>
            </box>
        </window>
    )

    return { button, menu }
}
