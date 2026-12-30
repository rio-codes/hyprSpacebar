# HyprSpacebar

HyprSpacebar is a Hyprland bar written with AGS 3.1 and GTK 3. It reads a HyprPanel-style config, places the modules named in `bar.layouts`, and draws them in a dark blue and black theme.

It is a small bar, not a port of HyprPanel. HyprPanel's settings app, theme editor, and most of its menus are not here. Colors, the world clock, and the cava width are in this source tree. The config file supplies the layout and the per-module settings listed below.

## Requirements

Arch packages that this bar imports:

- `hyprland`
- `aylurs-gtk-shell-git` (the `ags` command, 3.1)
- `libastal-hyprland-git`
- `libastal-mpris-git`
- `libastal-wireplumber-git`
- `libastal-bluetooth-git`
- `libastal-notifd-git`
- `libastal-cava-git` and `libcava`
- `libdbusmenu-gtk3` (tray menus; this is in the official repos)
- `curl` (weather)
- a Nerd Font, so the module glyphs render

Do not install `libastal-tray-git`. The tray is implemented in `tray.ts` with the StatusNotifier protocol. That AUR package pulls in a menu translator whose build wants MATE, XFCE, Vala Panel, and Budgie.

BlueZ needs to be running for the Bluetooth menu. Weather needs a [WeatherAPI](https://www.weatherapi.com/) key.

## Run

From this directory:

```bash
ags run --gtk 3 app.tsx
```

Quit:

```bash
ags quit -i hyprpanel-learn
```

The instance name is `hyprpanel-learn`. A second `ags run` with that name only messages the running process, so quit before starting again.

The config is read once at startup. Edit the file, quit, and start the bar again.

The bar is a top layer-shell window, exclusive, on every connected monitor. Monitor 0 is the layout this project was built around.

## Configuration

The file is `~/.config/hyprpanel/config.json`. Keys are flat strings, the same shape HyprPanel writes:

```json
{
  "bar.layouts": {
    "0": {
      "left": ["dashboard", "cava", "workspaces", "windowtitle"],
      "middle": ["worldclock"],
      "right": ["media", "weather", "volume", "bluetooth", "kbinput", "systray", "notifications", "power"]
    }
  }
}
```

A monitor is matched in this order: connector name (for example `HDMI-A-1`), then the Hyprland monitor id (`"0"`), then `"*"`. An unknown module name is drawn as a label of that name. The name `clock` is one of those. Monitor 1's layout in the sample config uses it, and this bar has no plain clock module.

`theme.*` keys in the config are not applied. The palette is the stylesheet at the bottom of `app.tsx`.

Anything not listed in the tables below is either hardcoded or ignored.

### Dashboard

The left-most button. Click opens a menu with the profile name, the last 10 opened applications, shortcuts, and directories. Escape closes it.

Recent apps are stored in `~/.cache/hyprpanel-learn/recent-apps.json`. A click focuses an open window of that class, or `gtk-launch`es a matching `.desktop` file.

| Key | Default | Meaning |
| --- | --- | --- |
| `bar.launcher.icon` | `󰣇` | Button glyph |
| `menus.dashboard.powermenu.avatar.name` | `system` | Profile label. The value `system` uses the Unix user name |
| `menus.dashboard.shortcuts.left.shortcut1` … `shortcut4` | Edge, Spotify, Discord, rofi | Each slot has `.command`, `.icon`, and `.tooltip` |
| `menus.dashboard.shortcuts.right.shortcut1` | hyprpicker | Same shape |
| `menus.dashboard.shortcuts.right.shortcut3` | empty command, so hidden | Same shape |
| `menus.dashboard.directories.left.directory1` … `directory3` | Downloads, Videos, Projects | `.command`, `.label`, `.tooltip`. The first token of the label is the icon |
| `menus.dashboard.directories.right.directory1` … `directory3` | Documents, Pictures, Home | Same shape |

A slot with an empty `command` is omitted. Right shortcut 2 is not read.

### Cava

Eight bars, shown only while any MPRIS player exists. There is no config key. The count is `BAR_COUNT` in `cava.tsx`.

### Workspaces

Hyprland workspaces `1` through the count, plus any other workspace that currently exists. Special workspaces (negative ids) are skipped. Empty workspaces use ``. An app with no icon map entry uses `󰣆`. Icons are 20px apart.

Clicking a workspace uses Hyprland's Lua dispatcher when `hyprctl dispatch eval 1` returns `ok` (`hl.dsp.focus`). Otherwise it dispatches `workspace N`.

| Key | Default | Meaning |
| --- | --- | --- |
| `bar.workspaces.workspaces` | `5` | How many numbered workspaces to always show |
| `bar.workspaces.applicationIconMap` | `{}` | Window class (or `class:` / `title:` prefix) to a glyph. Matching is a case-insensitive regular expression unless the key starts with `class:` or `title:` |

### Window title

The focused client's friendly name. With `custom_title` true, the label comes from `bar.windowtitle.title_map`, then `defaultWindowTitleMap.ts`, then the class name. Patterns are regular expressions tested against the lowercased window class. Dots are wildcards, so a literal dot has to be escaped.

| Key | Default | Meaning |
| --- | --- | --- |
| `bar.windowtitle.custom_title` | `true` | Use the friendly name instead of the raw title |
| `bar.windowtitle.class_name` | `true` | Used only when `custom_title` is false and the raw title is empty |
| `bar.windowtitle.label` | `true` | Show the text |
| `bar.windowtitle.icon` | `true` | Show the glyph |
| `bar.windowtitle.truncation` | `true` | Truncate long labels |
| `bar.windowtitle.truncation_size` | `50` | Maximum characters |
| `bar.windowtitle.title_map` | `[]` | Array of `[pattern, icon, label]` |

### World clock

Two zones, `America/Los_Angeles` and `Australia/Brisbane`, updated every second. Format is `Wed, 12-31 08:30 PM PST`, joined by `󰏩`. Zones, format, and divider are constants at the top of `app.tsx`. The config's world-clock keys are not read.

### Media

MPRIS. If `menus.media.preferredPlayer` is set, the chip follows the player whose bus name or identity contains that string. The usual value is the bus name `org.mpris.MediaPlayer2.YoutubeMusic` (Pear Desktop). When that player is absent, the chip says `Media` and clicks do nothing. It does not fall through to another player. With the key unset, the first player is used.

Click toggles play/pause. The label is `{artist} - {title}`.

| Key | Default | Meaning |
| --- | --- | --- |
| `menus.media.preferredPlayer` | empty | Bus name, bus suffix, or identity substring |
| `bar.media.truncation_size` | `50` | Maximum characters |

### Weather

Current conditions from WeatherAPI, refreshed at startup and every 10 minutes. The temperature is requested in Celsius and shown in Fahrenheit when the unit is `imperial`.

| Key | Default | Meaning |
| --- | --- | --- |
| `menus.clock.weather.location` | empty | Query string, such as a ZIP code |
| `menus.clock.weather.key` | empty | WeatherAPI key. This is a secret. Do not commit a config that contains it |
| `menus.clock.weather.unit` | `imperial` | `imperial` prints °F. Any other value prints °C |

### Volume

The WirePlumber default speaker. Scroll changes the volume by 5 percent, clamped from 0 to 150. Click mutes. There is no mixer menu.

### Bluetooth

Click opens a menu: power, scan, and up to 12 devices. Paired and connected devices stay listed. Others appear only while a scan is running. Click a device to disconnect, pair, or connect. Escape closes the menu.

### Keyboard

The main Hyprland keyboard, or the last keyboard if none is marked main. An English layout is shown as its region (`US`), otherwise the region in parentheses, otherwise the full map name.

| Key | Default | Meaning |
| --- | --- | --- |
| `bar.customModules.kbLayout.leftClick` | empty | Shell command run on click. Example: `hyprctl switchxkblayout your-keyboard next` |

### System tray

StatusNotifier host. The bar owns `org.kde.StatusNotifierWatcher` when that name is free, and displays the items that register. Left click activates the item, unless the item says it is only a menu. Right click opens the app's DBus menu. Scroll is forwarded.

Legacy XEmbed tray icons do not appear. Apps have to speak StatusNotifier.

| Key | Default | Meaning |
| --- | --- | --- |
| `bar.systray.ignore` | `[]` | Item ids to hide. Match is exact |
| `bar.systray.customIcons` | `{}` | Map of regular expression to `{ "icon", "color", "size" }`. `size` is a CSS length such as `16px` |

### Notifications

Icon only. A filled bell means something is unread, a slashed bell means Do Not Disturb. Click toggles Do Not Disturb. There is no notification list.

### Power

Click opens Sleep, Reboot, Logout, and Shutdown. Nothing runs until one of those is chosen. Cancel closes the menu.

| Key | Default |
| --- | --- |
| `menus.dashboard.powermenu.sleep` | `systemctl suspend` |
| `menus.dashboard.powermenu.reboot` | `systemctl reboot` |
| `menus.dashboard.powermenu.logout` | `hyprctl dispatch exit` |
| `menus.dashboard.powermenu.shutdown` | `systemctl poweroff` |

## Colors

Chips are `#161b33`, text is `#d7e6ff` and `#f5f8ff`, the active workspace is `#4c8dff`, and menus are `#0c1022`. Change the stylesheet in `app.start` inside `app.tsx`.

## Source map

| File | What it is |
| --- | --- |
| `app.tsx` | Startup, config load, layout, world clock, stylesheet |
| `dashboard.tsx` | Dashboard button and menu |
| `recentApps.ts` | Last 10 applications |
| `workspaces.tsx` | Hyprland workspaces |
| `windowtitle.tsx` | Focused window label |
| `defaultWindowTitleMap.ts` | Built-in class-to-name list |
| `cava.tsx` | Eight-bar visualizer |
| `media.tsx` | Preferred MPRIS player |
| `weather.tsx` | WeatherAPI current conditions |
| `volume.tsx` | Default speaker |
| `bluetooth.tsx` | Bluetooth menu |
| `kblayout.tsx` | Keyboard layout |
| `tray.ts` | StatusNotifier watcher and items |
| `systray.tsx` | Tray icons |
| `notifications.tsx` | Do Not Disturb |
| `power.tsx` | Power menu |
