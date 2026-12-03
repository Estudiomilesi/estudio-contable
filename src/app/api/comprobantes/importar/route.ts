import { checkClosedMonth } from '@/lib/monthLock';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/lib/mailer';

export async function POST(request: Request) {
  const senderEmail = request.headers.get('x-user-email') || undefined;
  try {
    const data = await request.json();
    const transactions = data.transactions;
    const shouldSendEmail = Boolean(data.sendEmail);

    if (!Array.isArray(transactions) || transactions.length === 0) {
      return NextResponse.json({ error: 'No se enviaron comprobantes para importar' }, { status: 400 });
    }

    let count = 0;
    let emailedCount = 0;
    const emailErrors: string[] = [];

    for (const tx of transactions) {
      const lockCheck = await checkClosedMonth(tx.date);
      if (lockCheck.isClosed) {
        return NextResponse.json({ error: lockCheck.errorMsg }, { status: 400 });
      }
    }

    const bancos = shouldSendEmail
      ? await prisma.bankAccount.findMany({ where: { isActive: true } })
      : [];

    // Procesar cada comprobante
    for (const tx of transactions) {
      // 1. Intentar hacer matching con un ABON- pendiente (generado por facturación masiva)
      const existingPending = await prisma.accountTransaction.findFirst({
        where: {
          clientId: tx.clientId,
          type: 'CHARGE',
          isEmailed: false,
          receiptNumber: { startsWith: 'ABON-' },
          date: { gte: new Date(new Date().getTime() - 45 * 24 * 60 * 60 * 1000) }
        },
        orderBy: { date: 'desc' }
      });

      // Validar si el monto coincide (±5 pesos)
      let isAmountMatch = false;
      if (existingPending) {
        const diffTotal = Math.abs(existingPending.amount - tx.amount);
        const diffNeto = Math.abs(existingPending.netAmount - tx.netAmount);
        if (diffTotal <= 5 || diffNeto <= 5) {
          isAmountMatch = true;
        }
      }

      let savedTx: any;

      if (existingPending && isAmountMatch) {
        // ACTUALIZAR el comprobante existente con los datos oficiales de AFIP
        savedTx = await prisma.accountTransaction.update({
          where: { id: existingPending.id },
          data: {
            date: new Date(tx.date),
            netAmount: tx.netAmount,
            ivaAmount: tx.ivaAmount,
            amount: tx.amount,
            description: tx.description,
            receiptNumber: tx.receiptNumber,
            receiptFileBase64: tx.pdfBase64 || existingPending.receiptFileBase64 || null,
            cae: tx.cae || null,
            caeDueDate: tx.caeDueDate ? new Date(tx.caeDueDate) : null,
            afipTipoCmp: tx.afipTipoCmp || null,
            items: {
              deleteMany: {},
              create: [
                {
                  concept: tx.conceptName || 'Honorarios',
                  amount: tx.netAmount
                }
              ]
            }
          },
          include: {
            client: { include: { defaultBankAccount: true } },
            paymentCondition: true
          }
        });
        count++;
      } else {
        // CREAR un comprobante nuevo
        savedTx = await prisma.accountTransaction.create({
          data: {
            clientId: tx.clientId,
            date: new Date(tx.date),
            type: tx.type,
            billingProfile: tx.billingProfile,
            netAmount: tx.netAmount,
            ivaAmount: tx.ivaAmount,
            amount: tx.amount,
            description: tx.description,
            receiptNumber: tx.receiptNumber || null,
            receiptFileBase64: tx.pdfBase64 || null,
            collaboratorName: tx.collaboratorName || null,
            collaboratorAmount: tx.collaboratorAmount || null,
            cae: tx.cae || null,
            caeDueDate: tx.caeDueDate ? new Date(tx.caeDueDate) : null,
            afipTipoCmp: tx.afipTipoCmp || null,
            items: {
              create: [
                {
                  concept: tx.conceptName || 'Honorarios',
                  amount: tx.netAmount
                }
              ]
            }
          },
          include: {
            client: { include: { defaultBankAccount: true } },
            paymentCondition: true
          }
        });
        count++;
      }

      // 2. Si el usuario tildó enviar por email y tenemos el PDF adjunto
      if (shouldSendEmail && tx.pdfBase64 && savedTx?.client) {
        const cliente = savedTx.client;
        if (!cliente.email || cliente.email === 'falta@email.com') {
          emailErrors.push(`${cliente.name}: sin dirección de email configurada`);
          continue;
        }

        try {
          const base64Data = tx.pdfBase64.split(',')[1] || tx.pdfBase64;
          const buffer = Buffer.from(base64Data, 'base64');

          const correosDestino = cliente.email.split(',').map((e: string) => e.trim()).join(', ');
          const firma = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI'
            ? 'Estudio Jurídico Cicconi'
            : (cliente.professionalLabel === 'F' ? 'Estudio Milesi' : 'Estudio Contable F&J');
          const colorPrincipal = '#7C4751';
          const colorFondoEtiqueta = '#F5ECE7';
          const colorTextoEtiqueta = '#55434F';
          const logoUrl = 'https://raw.githubusercontent.com/Estudiomilesi/estudio-contable/main/public/logo-dark.png';

          const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
          const txDate = new Date(savedTx.date);
          const periodoStr = `${meses[txDate.getMonth()]} ${txDate.getFullYear()}`;

          const conceptoPrincipal = process.env.NEXT_PUBLIC_STUDIO_NAME === 'CORI' ? 'Honorarios Jurídicos' : 'Honorarios Contables';
          const conceptoSecundario = tx.conceptName || 'Honorarios';
          const isNC = savedTx.type === 'PAYMENT';
          const titulo = isNC ? 'Aviso de Nota de Crédito' : 'Aviso de Honorarios';
          const textoPeriodo = isNC
            ? 'Te enviamos el detalle de la nota de crédito correspondiente al período'
            : 'Te enviamos el comprobante fiscal y detalle de los honorarios correspondientes al período';
          const labelTotal = isNC ? 'Total a favor' : 'Total a pagar';
          const subject = `${titulo} - ${periodoStr} - ${firma}`;
          const afipDescription = savedTx.description || savedTx.receiptNumber || 'Comprobante AFIP';

          let bankToShow = cliente.defaultBankAccount;
          if (!bankToShow) {
            if (savedTx.billingProfile === 'FEDE_RI') {
              bankToShow = bancos.find(b => b.isFedeRIDefault) || null;
            } else if (savedTx.billingProfile === 'JUANMA_MONO') {
              bankToShow = bancos.find(b => b.isJuanmaMonoDefault) || null;
            }
          }

          const html = `
          <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 12px; background-color: #ffffff; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
            <div style="padding: 30px;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 25px;">
                <tr>
                  <td align="left" valign="middle">
                    <h2 style="color: #1e293b; margin: 0; font-size: 22px; border-bottom: 3px solid ${colorPrincipal}; padding-bottom: 5px; display: inline-block;">${titulo}</h2>
                  </td>
                  <td align="right" valign="middle">
                    <img src="${logoUrl}" alt="${firma}" style="max-height: 65px; opacity: 0.9;" />
                  </td>
                </tr>
              </table>

              <p style="color: #334155; font-size: 16px;">Hola <strong>${cliente.name}</strong>,</p>
              <p style="color: #334155; font-size: 16px;">Esperamos que te encuentres muy bien.</p>
              <p style="color: #334155; font-size: 16px; margin-bottom: 25px; line-height: 1.6;">${textoPeriodo} <span style="background-color: ${colorFondoEtiqueta}; color: ${colorTextoEtiqueta}; padding: 4px 12px; border-radius: 16px; font-weight: bold; font-size: 15px; display: inline-block; border: 1px solid ${colorPrincipal}; margin-top: 4px; white-space: nowrap;">${periodoStr}</span>.</p>

              <div style="background-color: #f8fafc; border-left: 5px solid ${colorPrincipal}; padding: 20px; margin: 25px 0; border-radius: 0 8px 8px 0;">
                <p style="margin: 0 0 10px 0; color: #475569; font-size: 14px; line-height: 1.6;"><strong>Comprobante Oficial:</strong> <span style="background-color: #f1f5f9; border: 1px solid #cbd5e1; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 13px; color: #475569; white-space: nowrap;">${afipDescription}</span></p>
                <p style="margin: 0 0 16px 0; color: #475569; font-size: 14px; line-height: 1.8;">
                  <strong>Concepto:</strong>
                  <span style="background-color: ${colorFondoEtiqueta}; color: ${colorTextoEtiqueta}; padding: 4px 10px; border-radius: 6px; font-weight: 600; font-size: 13px; display: inline-block; margin-top: 4px;">${conceptoPrincipal} - ${conceptoSecundario}</span>
                </p>
                <p style="margin: 0; font-size: 24px; color: ${colorPrincipal};"><strong>${labelTotal}: $${Number(savedTx.amount).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></p>
              </div>

              ${!isNC ? `
                ${bankToShow ? `
                <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; padding: 20px; border-radius: 8px; margin: 25px 0;">
                  <h3 style="margin: 0 0 12px 0; color: #166534; font-size: 16px;">🏛️ Datos para transferencia</h3>
                  <p style="margin: 0 0 6px 0; color: #15803d; font-size: 15px;"><strong>Banco:</strong> ${bankToShow.name}</p>
                  ${bankToShow.cbu ? `<p style="margin: 0 0 6px 0; color: #15803d; font-size: 15px;"><strong>CBU/CVU:</strong> ${bankToShow.cbu}</p>` : ''}
                  ${bankToShow.alias ? `<p style="margin: 0; color: #15803d; font-size: 15px;"><strong>Alias:</strong> ${bankToShow.alias}</p>` : ''}
                </div>
                ` : ''}

                ${savedTx.paymentCondition ? `
                <p style="color: #334155; font-size: 15px; line-height: 1.5;"><strong>Condición de pago:</strong> ${savedTx.paymentCondition.name}</p>
                ` : ''}

                <p style="color: #334155; font-size: 15px; line-height: 1.5;">Por favor, recordá enviarnos el comprobante de transferencia una vez realizado el pago para poder imputarlo correctamente en tu cuenta.</p>
              ` : `
                <p style="color: #334155; font-size: 15px; line-height: 1.5;">Este comprobante generó un saldo a tu favor que se aplicará automáticamente a tus próximos cargos.</p>
              `}

              <p style="color: #334155; font-size: 16px; font-weight: 500; margin-top: 25px;">¡Gracias por elegirnos y confiar en nuestro equipo!</p>

              <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;" />

              <p style="color: #64748b; font-size: 14px; margin: 0;">Atentamente,</p>
              <p style="color: #0f172a; font-size: 18px; font-weight: bold; margin: 5px 0 0 0;">${firma}</p>
            </div>
          </div>
          `;

          await sendEmail(
            correosDestino,
            subject,
            html,
            [
              {
                filename: tx.fileName || `Comprobante_${savedTx.receiptNumber || 'AFIP'}.pdf`,
                content: buffer,
                contentType: 'application/pdf'
              }
            ],
            senderEmail
          );

          await prisma.accountTransaction.update({
            where: { id: savedTx.id },
            data: { isEmailed: true }
          });

          emailedCount++;
        } catch (mailErr: any) {
          console.error(`Error enviando email a ${cliente.name}:`, mailErr);
          emailErrors.push(`${cliente.name}: ${mailErr.message || 'error al enviar email'}`);
        }
      }
    }

    return NextResponse.json({ success: true, count, emailedCount, emailErrors });
  } catch (error: any) {
    console.error('Error importing AFIP comprobantes:', error);
    return NextResponse.json({ error: 'Error al importar: ' + error.message }, { status: 500 });
  }
}
