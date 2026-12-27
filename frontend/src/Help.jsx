import Modal from './Modal'
import { useLocale } from './locale'

export default function Help({ onClose }) {
  const { t } = useLocale()
  return <Modal title={t('How your wallet works')} onClose={onClose}><div className="help-content">
    <section><h3>{t('1. Get your credit')}</h3><p>{t('Create an account with zero credit, request your desired total limit, and wait for administrator approval. Use Refresh to see the decision.')}</p></section>
    <section><h3>{t('2. Purchase and repay')}</h3><p>{t('Choose a merchant and enter an amount. Purchases increase debt; simulated repayments reduce debt and restore credit.')}</p></section>
    <section><h3>{t('3. Track and refund')}</h3><p>{t('Search all your transactions, filter by type, and request a full or partial refund from a purchase. Refunds cannot exceed its unrefunded amount or your current debt.')}</p></section>
    <section><h3>{t('Account statement')}</h3><p>{t('Select dates to chart your daily purchases, repayments and refunds. Move the slider to inspect a day.')}</p></section>
    <section><h3>{t('Make it yours')}</h3><p>{t('Use the language and theme buttons above. Your choices are saved on this browser. Persian uses a right-to-left layout and Persian calendar dates.')}</p></section>
    <p className="notice">{t('Built for learning. No real money moves through this demo.')}</p>
  </div></Modal>
}
