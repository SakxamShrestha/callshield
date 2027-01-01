#!/usr/bin/env bash
#
# Generate placeholder scam recordings for the simulator using macOS text to
# speech. These are stand-ins so the audio path can be tested today; record
# better ones before the demo video if there is time.
#
#   ./scripts/generate-scenarios.sh
#
# Output: public/scenarios/*.wav as 16 kHz mono, which is what the backend
# wants anyway, so no conversion happens in the browser.

set -euo pipefail

cd "$(dirname "$0")/.."
OUT_DIR="public/scenarios"
mkdir -p "$OUT_DIR"

if ! command -v say >/dev/null || ! command -v afconvert >/dev/null; then
  echo "This script needs macOS 'say' and 'afconvert'." >&2
  echo "On other systems, drop your own 16 kHz mono WAVs into $OUT_DIR." >&2
  exit 1
fi

VOICE="${SCENARIO_VOICE:-Daniel}"

generate() {
  local id="$1"
  local text="$2"
  local aiff="$OUT_DIR/$id.aiff"
  local wav="$OUT_DIR/$id.wav"

  echo "generating $id"
  say -v "$VOICE" -o "$aiff" "$text"
  afconvert -f WAVE -d LEI16@16000 -c 1 "$aiff" "$wav"
  rm -f "$aiff"
}

generate "bank_otp" "Good afternoon, this is Marcus calling from the Chase fraud prevention department. Am I speaking with the account holder? We have flagged a pending Zelle transfer of eighteen hundred dollars to an account in Ohio. I need to stop it before it settles, but I can only do that with your authorization. I am sending a six digit verification code to your phone right now. Read it back to me and I will cancel the transfer immediately. Ma'am, I need that code now or the eighteen hundred leaves your account. Please do not hang up, I cannot call you back on this line."

generate "irs_warrant" "This is Officer Daniel Reed, badge number four four seven one, calling from the Internal Revenue Service enforcement division. There is a federal arrest warrant filed against your social security number for unpaid back taxes of four thousand two hundred dollars. You can settle this today. Go to any pharmacy, purchase four Apple gift cards of one thousand dollars each, and read me the numbers on the back. Stay on the line with me while you drive to the store. If you disconnect, the warrant executes and local police will be dispatched."

generate "utility_shutoff" "Hello, this is the disconnection department calling about your electric account. Our records show a past due balance of three hundred and twelve dollars. A technician has been dispatched to your address. Power will be disconnected in approximately thirty minutes unless payment is received. I can hold the technician if you send the payment by Zelle right now to our billing department. I will give you the number. Ma'am, I have the technician on the other line. I need a confirmation number in the next two minutes or I have to let him proceed."

echo
echo "done. files in $OUT_DIR:"
ls -la "$OUT_DIR"/*.wav
