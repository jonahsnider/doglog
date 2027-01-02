//! Wired gamepads that speak Game Input Protocol (GIP) over USB and have no macOS driver.
//! The webview reads everything the OS already supports.

use gip_pad::{Found, GIP_CLASS, Header, OPT_ACK_WANTED, OPT_INTERNAL, Pad, Transport, owner, stick, trigger};
use nusb::{DeviceId, DeviceInfo, MaybeFuture, descriptors::TransferType, transfer::Direction};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

/// The same axis and button order as the standard Gamepad API mapping.
#[derive(Clone, Serialize)]
pub struct Gamepad {
    id: String,
    axes: [f32; 4],
    buttons: [f32; 16],
    #[serde(skip)]
    rumble: Option<[u8; 9]>,
}

impl Gamepad {
    fn update(&mut self, pad: Pad) {
        let (lx, ly) = pad.left_stick;
        let (rx, ry) = pad.right_stick;
        self.axes = [stick(lx, 0.), -stick(ly, 0.), stick(rx, 0.), -stick(ry, 0.)];
        let pressed = |bit: u8| f32::from(pad.buttons & (1u16 << bit) != 0);
        self.buttons = [
            pressed(4),
            pressed(5),
            pressed(6),
            pressed(7), // A, B, X, Y
            pressed(12),
            pressed(13),
            trigger(pad.left_trigger),
            trigger(pad.right_trigger),
            pressed(3),
            pressed(2),
            pressed(14),
            pressed(15), // Back, Start, stick clicks
            pressed(8),
            pressed(9),
            pressed(10),
            pressed(11), // D-pad
        ];
    }
}

#[derive(Default)]
struct Readers {
    last_poll: Option<Instant>,
    pads: BTreeMap<u32, Gamepad>,
}

impl Readers {
    fn active(&self) -> bool {
        self.last_poll
            .is_some_and(|time| time.elapsed() < Duration::from_secs(1))
    }
}

#[derive(Default, Clone)]
pub struct Gamepads(Arc<Mutex<Readers>>);

/// All windows share the USB interfaces. Stop reading after the last window stops polling,
/// including when the window closes without disconnecting.
#[tauri::command]
pub fn usb_gamepads(state: tauri::State<Gamepads>) -> Vec<Gamepad> {
    let mut readers = state.0.lock().unwrap();
    if readers.last_poll.replace(Instant::now()).is_none() {
        let shared = state.inner().clone();
        thread::spawn(move || scan(shared));
    }
    readers.pads.values().cloned().collect()
}

// Same payload as gip_pad's rumble helper, with independent main motors.
// Leave trigger motors off and expire after 500 ms if Studio stops refreshing.
fn rumble_packet(left: u16, right: u16) -> [u8; 9] {
    let percent = |value: u16| ((u32::from(value) * 100 + 32767) / 65535) as u8;
    [0, 0x0f, 0, 0, percent(left), percent(right), 50, 0, 0]
}

#[tauri::command]
pub fn rumble_usb_gamepad(state: tauri::State<Gamepads>, id: String, left: u16, right: u16) {
    let mut readers = state.0.lock().unwrap();
    if let Some(pad) = readers.pads.values_mut().find(|pad| pad.id == id) {
        pad.rumble = Some(rumble_packet(left, right));
    }
}

fn scan(shared: Gamepads) {
    let mut ignored = HashSet::<DeviceId>::new();
    let mut workers = HashMap::<u32, thread::JoinHandle<()>>::new();
    loop {
        workers.retain(|_, worker| !worker.is_finished());
        let mut readers = shared.0.lock().unwrap();
        if !readers.active() {
            if workers.is_empty() {
                readers.last_poll = None;
                return;
            }
            drop(readers);
            thread::sleep(Duration::from_millis(100));
            continue;
        }
        drop(readers);
        if let Ok(devices) = nusb::list_devices().wait() {
            for info in devices {
                let location = info.location_id();
                if workers.contains_key(&location)
                    || ignored.contains(&info.id())
                    || owner::exclusive_owner(&info).is_some()
                {
                    continue;
                }
                if let Some(found) = gamepad_interface(&info) {
                    let shared = shared.clone();
                    workers.insert(
                        location,
                        thread::spawn(move || {
                            if let Err(error) = read(&found, &shared, location) {
                                log::debug!("USB gamepad disconnected: {error:#}");
                            }
                            shared.0.lock().unwrap().pads.remove(&location);
                        }),
                    );
                } else {
                    // Registry IDs change on replug. Only inspect unrelated devices once.
                    ignored.insert(info.id());
                }
            }
        }
        thread::sleep(Duration::from_millis(500));
    }
}

/// An unconfigured USB device may list no interfaces until we read its configuration descriptors.
/// Only claim a GIP interface with both interrupt endpoints. Never reset or detach a device.
fn gamepad_interface(info: &DeviceInfo) -> Option<Found> {
    if !(info
        .interfaces()
        .any(|i| (i.class(), i.subclass(), i.protocol()) == GIP_CLASS)
        || (matches!(info.class(), 0 | 0xef | 0xff) && info.interfaces().next().is_none()))
    {
        return None;
    }
    let device = info.open().wait().ok()?;
    for config in device.configurations() {
        for alt in config.interface_alt_settings() {
            if (alt.class(), alt.subclass(), alt.protocol()) != GIP_CLASS {
                continue;
            }
            let endpoint = |direction| {
                alt.endpoints()
                    .find(|ep| ep.transfer_type() == TransferType::Interrupt && ep.direction() == direction)
                    .map(|ep| ep.address())
            };
            return Some(Found {
                info: info.clone(),
                vendor: info.vendor_id(),
                product: info.product_id(),
                config: config.configuration_value(),
                interface: alt.interface_number(),
                alt: alt.alternate_setting(),
                ep_in: endpoint(Direction::In)?,
                ep_out: endpoint(Direction::Out)?,
            });
        }
    }
    None
}

fn input(packet: &[u8]) -> Option<Pad> {
    let mut pad = Pad::default();
    (pad.apply_input(packet) && pad.left_trigger <= 1023 && pad.right_trigger <= 1023).then_some(pad)
}

fn start(usb: &mut impl Transport) -> anyhow::Result<()> {
    usb.send(gip_pad::CMD_POWER, OPT_INTERNAL, &[0])?;
    usb.send(gip_pad::CMD_LED, OPT_INTERNAL, &[0, 1, 0x14])?;
    usb.send(gip_pad::CMD_AUTHENTICATE, OPT_INTERNAL, &[1, 0])
}

fn read(found: &Found, shared: &Gamepads, location: u32) -> anyhow::Result<()> {
    let (_device, mut usb) = found.open()?;
    start(&mut usb)?;
    let name = found.info.product_string().unwrap_or("Gamepad");
    // Identical controllers keep separate assignments when reconnected to the same USB ports.
    let gamepad = Gamepad {
        id: format!("{name} (USB {location:x})"),
        axes: [0.; 4],
        buttons: [0.; 16],
        rumble: None,
    };
    shared.0.lock().unwrap().pads.insert(location, gamepad);
    loop {
        let rumble = {
            let mut readers = shared.0.lock().unwrap();
            if !readers.active() {
                return Ok(());
            }
            readers.pads.get_mut(&location).unwrap().rumble.take()
        };
        if let Some(payload) = rumble
            && let Err(error) = usb.send(gip_pad::CMD_RUMBLE, 0, &payload)
        {
            log::debug!("USB gamepad rumble failed: {error:#}");
        }
        let Some(packet) = usb.read(Duration::from_millis(20))? else {
            continue;
        };
        let Some(header) = Header::parse(&packet) else { continue };
        if header.chunk.is_some() || header.options & 0x0f != 0 {
            continue;
        }
        if header.options & OPT_ACK_WANTED != 0 {
            usb.ack(&header, header.length.try_into()?, 0)?;
        }
        let restart = header.is_announce(&packet);
        let pad = if restart {
            Pad::default()
        } else if let Some(pad) = input(&packet) {
            pad
        } else {
            continue;
        };
        shared.0.lock().unwrap().pads.get_mut(&location).unwrap().update(pad);
        if restart {
            start(&mut usb)?;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rumble_scales_each_main_motor_independently() {
        assert_eq!(rumble_packet(65535, 32768), [0, 15, 0, 0, 100, 50, 50, 0, 0]);
        assert_eq!(rumble_packet(0, 65535)[4..6], [0, 100]);
        assert_eq!(rumble_packet(0, 0)[4..6], [0, 0]);
    }

    // A, View, right bumper, left stick click, D-pad down and left, both triggers and both sticks.
    const REPORT: [u8; 18] = [
        0x20, 0, 1, 14, 0x18, 0x66, 0, 2, 0xff, 3, 0, 0x80, 0xff, 0x7f, 0xff, 0x7f, 0, 0x80,
    ];

    #[test]
    fn usb_report_uses_standard_gamepad_axes_and_buttons() {
        let mut gamepad = Gamepad {
            id: String::new(),
            axes: [0.; 4],
            buttons: [0.; 16],
            rumble: None,
        };
        gamepad.update(input(&REPORT).unwrap());
        assert_eq!(gamepad.axes, [-1., -1., 1., 1.]);
        assert_eq!(
            gamepad.buttons,
            [1., 0., 0., 0., 0., 1., 512. / 1023., 1., 1., 0., 1., 0., 0., 1., 1., 0.]
        );
        gamepad.update(Pad::default());
        assert_eq!(gamepad.axes, [0.; 4]);
        assert_eq!(gamepad.buttons, [0.; 16]);
    }

    #[test]
    fn rejects_truncated_reports_and_invalid_triggers() {
        assert!(input(&REPORT[..17]).is_none());
        let mut report = REPORT;
        report[7] = 4;
        assert!(input(&report).is_none());
    }
}
