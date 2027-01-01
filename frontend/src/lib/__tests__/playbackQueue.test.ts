import { describe, expect, it } from "vitest";

import { toFloat32 } from "../playbackQueue";

describe("toFloat32", () => {
  it("converts little-endian int16 samples to the -1..1 range", () => {
    // Arrange: 0, max positive, max negative, as little-endian int16
    const bytes = new Uint8Array([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80]);

    // Act
    const result = toFloat32(bytes.buffer);

    // Assert
    expect(result.length).toBe(3);
    expect(result[0]).toBe(0);
    expect(result[1]).toBeCloseTo(1, 4);
    expect(result[2]).toBe(-1);
  });

  it("reads little-endian rather than big-endian", () => {
    // Arrange: 0x0100 LE is 1; read big-endian it would be 256.
    const bytes = new Uint8Array([0x01, 0x00]);

    // Act
    const result = toFloat32(bytes.buffer);

    // Assert
    expect(result[0]).toBeCloseTo(1 / 32768, 8);
  });

  it("ignores a trailing odd byte instead of throwing", () => {
    // A chunk split mid-sample should not kill playback.
    // Arrange
    const bytes = new Uint8Array([0x00, 0x00, 0x42]);

    // Act
    const result = toFloat32(bytes.buffer);

    // Assert
    expect(result.length).toBe(1);
  });

  it("returns an empty array for an empty buffer", () => {
    // Arrange / Act
    const result = toFloat32(new ArrayBuffer(0));

    // Assert
    expect(result.length).toBe(0);
  });
});
