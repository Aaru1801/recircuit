import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { ScanResult } from '../../api/types'
import { Badge, Callout, Card, PageHeader } from '../../components/ui'
import { useSession } from '../../state/store'
import { scanSource } from '../scan/util'
import ButtonTest from './ButtonTest'
import { MOUSE_ITEM_ID } from './inventoryBatch'
import SaveCard from './SaveCard'
import ScrollTest from './ScrollTest'
import { InterfaceIcon } from '../../components/InterfaceIcon'
import styles from './TestPage.module.css'

export default function TestPage() {
  const scan = useSession((s) => s.scan)
  const { hash } = useLocation()

  useEffect(() => {
    if (hash === '#buttons') document.getElementById('buttons')?.scrollIntoView({ block: 'start' })
  }, [hash])

  return (
    <main className="rc-page">
      <PageHeader
        eyebrow="Test"
        title="Find out what still works."
        lede={scan?.item.category === MOUSE_ITEM_ID
          ? 'Plug your wired mouse into this computer to check its wheel and buttons before you reuse it.'
          : 'Test the parts you recovered and save the results for your next build.'}
      />
      {!scan ? (
        <Card className={styles.empty}>
          <span className={styles.iconSlot}><InterfaceIcon name="mouse" size={27} /></span>
          <h2>Start with a scan</h2>
          <p>Take a photo of a wired mouse or try the sample scan to start testing.</p>
          <Link to="/" className="rc-btn rc-btn--primary">Open Scan <InterfaceIcon name="arrow" size={16} /></Link>
        </Card>
      ) : scan.item.category === MOUSE_ITEM_ID ? (
        <MouseTests key={scan.scan_id} scan={scan} />
      ) : (
        <div className={styles.unsupported}>
          <TestedItem scan={scan} />
          <NoTestsFor scan={scan} />
        </div>
      )}
    </main>
  )
}

function TestedItem({ scan }: { scan: ScanResult }) {
  const source = scanSource(scan)
  const [imageFailed, setImageFailed] = useState(false)
  return (
    <Card className={styles.item} pad={false}>
      <div className={styles.itemMedia}>
        {imageFailed ? (
          <InterfaceIcon name="mouse" size={34} />
        ) : (
          <img className={styles.itemThumb} src={scan.image_url} alt="" onError={() => setImageFailed(true)} />
        )}
      </div>
      <div className={styles.itemText}>
        <p className={styles.kicker}>Scanned device</p>
        <h2 className={styles.itemTitle}>{scan.item.label}</h2>
        {scan.item.specific_model && <p className={styles.muted}>{scan.item.specific_model}</p>}
        <div className={styles.itemSide}>
          <Badge tone={source.tone}>{source.label}</Badge>
          <Link to="/">View scan <InterfaceIcon name="arrow" size={14} /></Link>
        </div>
      </div>
    </Card>
  )
}

function MouseTests({ scan }: { scan: ScanResult }) {
  const setScrollTest = useSession((s) => s.setScrollTest)
  const [confirmed, setConfirmed] = useState(() => useSession.getState().scrollTest?.userConfirmedDevice ?? false)

  const changeConfirmed = (value: boolean) => {
    setConfirmed(value)
    const current = useSession.getState().scrollTest
    if (current) setScrollTest({ ...current, userConfirmedDevice: value })
  }

  return (
    <div className={styles.page}>
      <div className={styles.primary}>
        <ScrollTest confirmed={confirmed} />
        <ButtonTest />
      </div>
      <aside className={styles.side} aria-label="Device and inventory">
        <TestedItem scan={scan} />
        <SaveCard scan={scan} confirmed={confirmed} onConfirmedChange={changeConfirmed} />
      </aside>
    </div>
  )
}

function NoTestsFor({ scan }: { scan: ScanResult }) {
  if (scan.source === 'unavailable') {
    return (
      <Callout tone="warn" title="Identify your device">
        <p><Link to="/">Go back to the scan</Link> and choose the device type, or use the sample scan.</p>
      </Callout>
    )
  }
  return (
    <Callout tone="info" title="Testing is available for wired USB mice">
      <p><Link to="/">Scan a wired mouse</Link> to test its wheel and buttons, or <Link to="/build">see what you can build</Link> from the parts you have saved.</p>
    </Callout>
  )
}
