import * as Device from 'expo-device';
import { Dimensions, Platform, PixelRatio } from 'react-native';
import RNDeviceInfo from 'react-native-device-info';

/**
 * Device detection.
 *
 * Every value is reported as-is, or `null` when it cannot be detected — the
 * UI shows "Unavailable" for null. Nothing is invented.
 */
export interface DetectedDevice {
  manufacturer: string | null;
  brand: string | null;
  model: string | null;
  deviceName: string | null;
  ramGb: number | null;
  processor: string | null;
  gpu: string | null;
  resolution: string | null;
  refreshRateHz: number | null;
  androidVersion: string | null;
  screenDensityDpi: number | null;
  isEmulator: boolean;
}

/** Safe wrapper: returns fallback when a native call throws/unavailable. */
function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function clean(value: string | null | undefined): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

function readRamGb(): number | null {
  const bytes =
    safe(() => Device.totalMemory, null) ??
    safe(() => RNDeviceInfo.getTotalMemorySync(), null);
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  const gb = bytes / (1024 * 1024 * 1024);
  // Devices report slightly less than the marketed capacity (5.6 GB → 6 GB).
  return gb >= 1 ? Math.round(gb) : Math.round(gb * 10) / 10;
}

function readRefreshRate(): number | null {
  const window = safe(() => Dimensions.get('window') as { refreshRate?: number }, {});
  const screen = safe(() => Dimensions.get('screen') as { refreshRate?: number }, {});
  const rate = window.refreshRate || screen.refreshRate || 0;
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null;
  return Math.round(rate);
}

function readDensity(): number | null {
  const density = safe(() => PixelRatio.get() * 160, 0);
  if (density && Number.isFinite(density) && density > 0) return Math.round(density);
  return null;
}

function readResolution(): string | null {
  // Prefer the native display property ("1080x2400") when available.
  const display = clean(safe(() => RNDeviceInfo.getDisplaySync(), ''));
  if (display) {
    const parts = display.toLowerCase().split('x').map((p) => Number(p.trim()));
    if (parts.length === 2 && parts[0]! > 0 && parts[1]! > 0) {
      return `${parts[0]} × ${parts[1]}`;
    }
  }
  const { width, height } = safe(() => {
    const screen = Dimensions.get('screen');
    return { width: screen.width, height: screen.height };
  }, { width: 0, height: 0 });
  if (!width || !height) return null;
  const ratio = PixelRatio.get();
  return `${Math.round(width * ratio)} × ${Math.round(height * ratio)}`;
}

function readProcessor(): string | null {
  const hardware = clean(safe(() => RNDeviceInfo.getHardwareSync(), ''));
  if (hardware) return hardware;
  const arch = clean(Device.supportedCpuArchitectures?.[0] ?? null);
  return arch;
}

/** No cross-platform JS API exposes the GPU renderer without a native module. */
function readGpu(): string | null {
  return null;
}

let cached: DetectedDevice | null = null;

export function detectDevice(force = false): DetectedDevice {
  if (cached && !force) return cached;

  const manufacturer =
    clean(Device.manufacturer) ?? clean(safe(() => RNDeviceInfo.getManufacturerSync(), ''));
  const brand = clean(Device.brand) ?? clean(safe(() => RNDeviceInfo.getBrand(), ''));
  const model = clean(Device.modelName) ?? clean(safe(() => RNDeviceInfo.getModel(), ''));
  const deviceName = clean(Device.deviceName) ?? model ?? brand;
  const osVersion = clean(Device.osVersion) ?? clean(String(Platform.Version ?? ''));

  cached = {
    manufacturer,
    brand,
    model,
    deviceName,
    ramGb: readRamGb(),
    processor: readProcessor(),
    gpu: readGpu(),
    resolution: readResolution(),
    refreshRateHz: readRefreshRate(),
    androidVersion: osVersion,
    screenDensityDpi: readDensity(),
    isEmulator: safe(() => RNDeviceInfo.isEmulatorSync(), false),
  };
  return cached;
}

/** Body payload for POST /api/sensi/recommendation (device info; untrusted by design). */
export function devicePayload(device: DetectedDevice) {
  return {
    manufacturer: device.manufacturer ?? '',
    brand: device.brand ?? '',
    model: device.model ?? '',
    ramGb: device.ramGb,
    processor: device.processor ?? '',
    gpu: device.gpu ?? '',
    resolution: device.resolution ?? '',
    refreshRateHz: device.refreshRateHz,
    androidVersion: device.androidVersion ?? '',
    screenDensityDpi: device.screenDensityDpi,
  };
}
