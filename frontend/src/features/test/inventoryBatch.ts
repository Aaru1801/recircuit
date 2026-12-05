// The inventory batch written after the scroll test (docs/SPEC.md "Inventory written after a
// passed scroll test"). The Build step scores projects from exactly these entries.
import type {
  ButtonTestResult,
  InventoryItem,
  InventoryItemIn,
  InventoryStatus,
  ScanResult,
  ScrollTestResult,
  TestRecord,
} from '../../api/types'
import { PATTERN_WORD } from './wheel'

export const MOUSE_ITEM_ID = 'wired_mouse'
export const MOUSE_ASSEMBLY_ID = 'wired_mouse_assembly'

export function buttonTestPassed(result: ButtonTestResult | null): boolean {
  return Boolean(result?.left && result.right && result.middle)
}

/** A failed scroll test saves "partial" when some targets lit up, otherwise "faulty". */
export function scrollStatus(result: ScrollTestResult): InventoryStatus {
  if (result.passed) return 'working'
  return result.targetsHit > 0 ? 'partial' : 'faulty'
}

export function scrollRecord(result: ScrollTestResult): TestRecord {
  return {
    test_id: 'scroll_test',
    label: 'Scroll test',
    passed: result.passed,
    detail: `${result.targetsHit}/${result.targetsTotal} targets, ${result.wheelEvents} wheel events, ${PATTERN_WORD[result.pattern]} pattern`,
    at: result.at,
  }
}

export function buildMouseBatch(
  scan: ScanResult,
  scroll: ScrollTestResult,
  buttons: ButtonTestResult | null,
): InventoryItemIn[] {
  const source = { source_scan_id: scan.scan_id, source_item_label: scan.item.label }
  const scrollTest = scrollRecord(scroll)
  const status = scrollStatus(scroll)
  // Wheel events can only reach the page through the mouse's own USB board and cable.
  const usbWorks = scroll.wheelEvents > 0
  const buttonsWork = buttonTestPassed(buttons)
  const buttonRecord: TestRecord[] =
    buttons && buttonsWork
      ? [
          {
            test_id: 'button_test',
            label: 'Click test',
            passed: true,
            detail: 'Left, right and wheel press all registered',
            at: buttons.at,
          },
        ]
      : []

  return [
    {
      kind: 'assembly',
      component_type: MOUSE_ASSEMBLY_ID,
      label: 'Wired USB mouse (intact: board, wheel, buttons, cable)',
      status,
      tests: [scrollTest],
      ...source,
    },
    {
      kind: 'component',
      component_type: 'scroll_wheel',
      label: 'Scroll input',
      status,
      tests: [scrollTest],
      notes: 'Encoder type not identified yet (likely a mechanical rotary encoder).',
      ...source,
    },
    {
      kind: 'component',
      component_type: 'usb_cable',
      label: 'USB cable and plug',
      status: usbWorks ? 'working' : 'untested',
      tests: usbWorks
        ? [
            {
              test_id: 'usb_enumeration',
              label: 'USB connection',
              passed: true,
              detail: 'Computer received wheel events over USB',
              at: scroll.at,
            },
          ]
        : [],
      ...source,
    },
    {
      kind: 'component',
      component_type: 'mouse_button',
      label: 'Buttons (left, right, wheel)',
      status: buttonsWork ? 'working' : 'untested',
      tests: buttonRecord,
      ...source,
    },
    {
      kind: 'component',
      component_type: 'optical_sensor',
      label: 'Optical sensor',
      status: 'untested',
      tests: [],
      ...source,
    },
  ]
}

/** True when every entry of the batch is already in the inventory with the same status and tests. */
export function isBatchSaved(batch: InventoryItemIn[], inventory: InventoryItem[]): boolean {
  return batch.every((want) =>
    inventory.some(
      (have) =>
        have.source_scan_id === want.source_scan_id &&
        have.component_type === want.component_type &&
        have.status === (want.status ?? 'untested') &&
        sameTests(have.tests, want.tests ?? []),
    ),
  )
}

function sameTests(a: TestRecord[], b: TestRecord[]): boolean {
  return a.length === b.length && a.every((t, i) => t.test_id === b[i].test_id && t.passed === b[i].passed && t.at === b[i].at)
}
