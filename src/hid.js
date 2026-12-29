import HID from 'node-hid';
export default {
  devices: (vid, pid) => HID.devicesAsync(vid, pid),
  open: path => HID.HIDAsync.open(path),
};
