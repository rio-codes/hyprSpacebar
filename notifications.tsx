import { createBinding, createComputed } from "ags"
import AstalNotifd from "gi://AstalNotifd?version=0.1"

const notifd = AstalNotifd.get_default()
const notifications = createBinding(notifd, "notifications")
const doNotDisturb = createBinding(notifd, "dontDisturb")

export function Notifications() {
    const icon = createComputed(() => {
        if (doNotDisturb()) {
            return "󰂛"
        }
        return [...notifications()].length > 0 ? "󱅫" : "󰂚"
    })

    return (
        <button
            class="notifications"
            tooltipText={doNotDisturb((on) => (on ? "Do not disturb" : "Notifications"))}
            onClicked={() => notifd.set_dont_disturb(!notifd.get_dont_disturb())}
        >
            <label label={icon} />
        </button>
    )
}
