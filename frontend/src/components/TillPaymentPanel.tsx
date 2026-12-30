import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getTillPayments, subscribeMpesaEvents } from '../services/mpesa';

export default function TillPaymentPanel({
  branchId, amount, selected, onSelect, onValidityChange, locked,
}: {
  branchId: string;
  amount: number;
  selected: string;
  onSelect: (receipt: string) => void;
  onValidityChange: (valid: boolean) => void;
  locked: boolean;
}) {
  const client = useQueryClient();
  useEffect(() => {
    if (locked) return;
    return subscribeMpesaEvents(`/api/v1/mpesa/till/events?branchId=${encodeURIComponent(branchId)}`, () => {
      void client.invalidateQueries({ queryKey: ['mpesa-till-payments', branchId] });
    });
  }, [branchId, locked, client]);
  const payments = useQuery({
    queryKey: ['mpesa-till-payments', branchId, selected.length >= 8 ? selected : ''],
    queryFn: () => getTillPayments(branchId, selected.length >= 8 ? selected : ''),
    enabled: !locked,
    refetchInterval: 1000,
    refetchIntervalInBackground: false,
    retry: false,
  });
  const matching = (payments.data ?? []).filter((payment) => !payment.reviewRequired && Math.round(Number(payment.amount) * 100) === Math.round(amount * 100));
  const selectedPayment = (payments.data ?? []).find((payment) => payment.receiptNumber === selected);
  const isMatch = !payments.isError && matching.some((payment) => payment.receiptNumber === selected);
  useEffect(() => onValidityChange(locked ? Boolean(selected) : isMatch), [locked, selected, isMatch, onValidityChange]);
  return (
    <section className="till-payment-panel" aria-label="Till payment matching">
      <strong>Match the customer’s till payment</strong>
      <p>Ask for their M-Pesa transaction code. Select the matching code below; equal amounts can belong to different customers.</p>
      {locked ? <p role="status">The checkout is saved for retry with transaction {selected}.</p> : (
        <>
          <label className="payment-input-field">
            <span>Customer transaction code</span>
            <input value={selected} maxLength={40} autoComplete="off" autoCapitalize="characters"
              onChange={(event) => onSelect(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
          </label>
          {payments.isPending ? <p role="status">Checking for till payments…</p> :
            payments.isError ? <p role="alert">Cannot load till payments. Reconnect before completing this sale.</p> :
            matching.length === 0 ? <p role="status">No unmatched payments for this amount yet. Waiting for confirmation…</p> : (
              <div className="till-payment-list" aria-label="Payments matching this amount">
                {matching.map((payment) => (
                  <button className={`till-payment-choice ${selected === payment.receiptNumber ? 'is-selected' : ''}`}
                    type="button" key={payment.id} onClick={() => onSelect(payment.receiptNumber)}>
                    <strong>{payment.receiptNumber}</strong>
                    <span>KSh {Number(payment.amount).toLocaleString('en-KE')} {payment.payerMask && `· ${payment.payerMask}`}</span>
                    <small>{new Date(payment.paidAt).toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}</small>
                  </button>
                ))}
              </div>
            )}
          {selected && selectedPayment?.reviewRequired ? (
            <p role="alert">This payment has conflicting notifications and requires a manager to review it against the merchant records.</p>
          ) : selected && selectedPayment && !isMatch ? (
            <p role="alert">This payment is KSh {Number(selectedPayment.amount).toLocaleString('en-KE')}; it does not match the M-Pesa amount due. Review it before completing the sale.</p>
          ) : selected && !isMatch && !payments.isPending && !payments.isError ? (
            <p role="status">No available confirmed payment with this code and amount. It may still be pending, already used, or require review.</p>
          ) : null}
        </>
      )}
    </section>
  );
}
