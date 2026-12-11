import { prisma } from '@/lib/prisma';

export async function recalculatePaymentIva(paymentId: string) {
  const payment = await prisma.accountTransaction.findUnique({
    where: { id: paymentId },
    select: { amount: true }
  });
  if (!payment) return;

  // Buscar todas las aplicaciones del pago
  const applications = await prisma.paymentApplication.findMany({
    where: { paymentId },
    include: { charge: true }
  });

  let totalIvaCollected = 0;
  let totalNetCollected = 0;
  let totalApplied = 0;

  for (const app of applications) {
    const charge = app.charge;
    totalApplied += app.amount;
    if (charge.amount > 0) {
      // Proporción del IVA en este cargo
      const ivaRatio = charge.ivaAmount / charge.amount;
      const netRatio = charge.netAmount > 0 ? (charge.netAmount / charge.amount) : (1 - ivaRatio);

      totalIvaCollected += app.amount * ivaRatio;
      totalNetCollected += app.amount * netRatio;
    } else {
      totalNetCollected += app.amount;
    }
  }

  // El remanente sin aplicar (a cuenta) se mantiene en el neto para que no se pierda en reportes de cobranza
  const unappliedRemainder = Math.max(0, payment.amount - totalApplied);
  totalNetCollected += unappliedRemainder;

  // Actualizar el pago con los montos separados
  await prisma.accountTransaction.update({
    where: { id: paymentId },
    data: {
      ivaAmount: totalIvaCollected,
      netAmount: totalNetCollected
    }
  });
}
