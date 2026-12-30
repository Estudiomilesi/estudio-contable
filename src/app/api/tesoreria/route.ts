import { checkClosedMonth } from '@/lib/monthLock';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { parseToUtcNoon } from '@/lib/dateUtils';
import { recalculatePaymentIva } from '@/lib/iva';
import { getJwtSecret } from '@/lib/auth';

export async function GET(request: Request) {
  try {
    const allTxs = await prisma.treasuryTransaction.findMany({
      orderBy: [
        { date: 'asc' },
        { createdAt: 'asc' }
      ],
      include: { client: true, employee: { select: { id: true, name: true } } }
    });

    const saldos: Record<string, number> = { 
      'CAJA': 0, 
      'CAJA IVA': 0, 
      'BANCOS FEDE': 0, 
      'BANCOS JUANMA': 0, 
      'CHEQUES': 0 
    };
    
    let userRole = request.headers.get('x-user-role') || 'COLLABORATOR';
    if (!request.headers.get('x-user-role')) {
      const cookieStore = require('next/headers').cookies;
      const store = await cookieStore();
      const token = store.get('auth_token')?.value;
      if (token) {
        try {
          const { jwtVerify } = require('jose');
          const { payload } = await jwtVerify(token, getJwtSecret());
          if (payload.role) userRole = payload.role as string;
        } catch(e) {}
      }
    }

    const txsWithBalance = allTxs.map(t => {
      if (saldos[t.account] === undefined) saldos[t.account] = 0;
      saldos[t.account] += t.amount;
      
      let description = t.description;
      
      if ((t.category === 'Sueldos' || t.category?.includes('Participacion') || t.category?.includes('Participación')) && userRole !== 'ADMIN') {
        description = `Pago de ${t.category} Varios`;
      } else if (t.employee?.name) {
        description = `${description || ''} - Colaborador: ${t.employee.name}`.trim();
        if (description.startsWith('- ')) description = description.substring(2);
      }

      return {
        ...t,
        description,
        runningBalance: saldos[t.account]
      };
    });

    const isJuanma = request.headers.get('x-is-juanma') === 'true';
    let filteredTxs = txsWithBalance.reverse();
    
    if (isJuanma) {
      filteredTxs = filteredTxs.filter(t => {
        if (t.category === 'Sueldos') return true;
        if (!t.client) return false;
        return t.client.professionalLabel === 'F' || t.client.professionalLabel === 'FJ' || t.client.professionalLabel === 'JF';
      });
    }

    const checksEnCartera = await prisma.check.findMany({
      where: { status: 'IN_PORTFOLIO' },
      include: { client: true },
      orderBy: { dueDate: 'asc' }
    });

    return NextResponse.json({
      transacciones: filteredTxs,
      saldos,
      cartera: checksEnCartera
    });
  } catch (error) {
    return NextResponse.json({ error: 'Error al obtener datos de tesorería' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const data = await request.json();
    const lockCheck = await checkClosedMonth(data.date);
    if (lockCheck.isClosed) {
      return NextResponse.json({ error: lockCheck.errorMsg }, { status: 400 });
    }
    let txAmount = parseFloat(data.amount);

    if (data.type === 'TRANSFER') {
      let parsedAmount = Math.abs(txAmount || 0);
      if (!data.toAccount || data.account === data.toAccount) {
        return NextResponse.json({ error: 'Cuenta destino inválida' }, { status: 400 });
      }

      // Validar cheques si el origen es CHEQUES
      if (data.account === 'CHEQUES') {
        if (!data.selectedCheckIds || data.selectedCheckIds.length === 0) {
          return NextResponse.json({ error: 'Debe seleccionar al menos un cheque para transferir' }, { status: 400 });
        }
        const checksToPay = await prisma.check.findMany({
          where: { id: { in: data.selectedCheckIds }, status: 'IN_PORTFOLIO' }
        });
        if (checksToPay.length !== data.selectedCheckIds.length) {
          return NextResponse.json({ error: 'Algunos cheques ya no están en cartera' }, { status: 400 });
        }
        const totalChecks = checksToPay.reduce((sum, c) => sum + c.amount, 0);
        parsedAmount = totalChecks;
      }

      // Validar cheques entrantes si el destino es CHEQUES
      if (data.toAccount === 'CHEQUES') {
        if (!data.incomingChecks || !Array.isArray(data.incomingChecks) || data.incomingChecks.length === 0) {
          return NextResponse.json({ error: 'Debe ingresar al menos un cheque recibido' }, { status: 400 });
        }
        const totalIncoming = data.incomingChecks.reduce((sum: number, c: any) => sum + (parseFloat(c.amount) || 0), 0);
        if (totalIncoming <= 0) {
          return NextResponse.json({ error: 'El monto de los cheques debe ser mayor a 0' }, { status: 400 });
        }
        parsedAmount = Math.abs(totalIncoming);
      }

      if (parsedAmount <= 0 || isNaN(parsedAmount)) {
        return NextResponse.json({ error: 'Importe inválido' }, { status: 400 });
      }

      const txOut = await prisma.treasuryTransaction.create({
        data: {
          date: parseToUtcNoon(data.date),
          amount: -parsedAmount,
          type: 'TRANSFER',
          account: data.account,
          category: 'Pase de Caja',
          description: data.description || `Pase hacia ${data.toAccount}`,
        }
      });

      const txIn = await prisma.treasuryTransaction.create({
        data: {
          date: parseToUtcNoon(data.date),
          amount: parsedAmount,
          type: 'TRANSFER',
          account: data.toAccount,
          category: 'Pase de Caja',
          description: data.description || `Pase desde ${data.account}`,
        }
      });

      if (data.account === 'CHEQUES') {
        await prisma.check.updateMany({
          where: { id: { in: data.selectedCheckIds } },
          data: { status: 'DELIVERED', outgoingTxId: txOut.id }
        });
      }

      if (data.toAccount === 'CHEQUES') {
        for (const checkData of data.incomingChecks) {
          if (!checkData.number || !checkData.bank || !checkData.amount) continue;
          await prisma.check.create({
            data: {
              number: checkData.number,
              bank: checkData.bank,
              issueDate: parseToUtcNoon(checkData.issueDate || data.date),
              dueDate: parseToUtcNoon(checkData.dueDate),
              amount: Math.abs(parseFloat(checkData.amount)),
              clientId: data.clientId || null,
              incomingTxId: txIn.id,
              isEcheq: checkData.isEcheq === true
            }
          });
        }
      }

      return NextResponse.json({ success: true }, { status: 201 });
    }
    
    txAmount = parseFloat(data.amount || '0');
    
    // Si es un egreso de cheques, sumamos los cheques seleccionados
    if (data.account === 'CHEQUES' && data.type !== 'INCOME') {
      if (!data.selectedCheckIds || data.selectedCheckIds.length === 0) {
        return NextResponse.json({ error: 'Debe seleccionar al menos un cheque' }, { status: 400 });
      }
      
      const checksToPay = await prisma.check.findMany({
        where: { id: { in: data.selectedCheckIds }, status: 'IN_PORTFOLIO' }
      });
      
      if (checksToPay.length !== data.selectedCheckIds.length) {
        return NextResponse.json({ error: 'Algunos cheques ya no están en cartera' }, { status: 400 });
      }

      const totalChecks = checksToPay.reduce((sum, c) => sum + c.amount, 0);
      txAmount = -totalChecks; // Egresos son negativos en nuestra lógica de TreasuryTransaction
    }

    // Si es un ingreso de cheques, sumamos los cheques entrantes
    if (data.account === 'CHEQUES' && data.type === 'INCOME') {
      if (!data.incomingChecks || !Array.isArray(data.incomingChecks) || data.incomingChecks.length === 0) {
        return NextResponse.json({ error: 'Debe ingresar al menos un cheque' }, { status: 400 });
      }
      
      const totalChecks = data.incomingChecks.reduce((sum: number, c: any) => sum + (parseFloat(c.amount) || 0), 0);
      if (totalChecks <= 0) {
        return NextResponse.json({ error: 'El monto de los cheques debe ser mayor a 0' }, { status: 400 });
      }
      txAmount = Math.abs(totalChecks);
    }

    // Evitar desfase de zona horaria usando T12:00:00
    const parseDate = (dString: string) => {
      if (!dString) return new Date();
      if (dString.includes('T')) return new Date(dString);
      return new Date(`${dString}T12:00:00`);
    };

    // Caso especial: Cobro de Honorarios dividido entre 2 o más clientes (ej. 1 cheque cancela 2 cuentas corrientes)
    if (
      data.type === 'INCOME' &&
      data.category === 'Honorarios' &&
      Array.isArray(data.clientAllocations) &&
      data.clientAllocations.length > 1
    ) {
      const sumAlloc = data.clientAllocations.reduce(
        (sum: number, a: any) => sum + Math.abs(parseFloat(a.amount) || 0),
        0
      );
      if (sumAlloc <= 0) {
        return NextResponse.json({ error: 'La suma de importes asignados debe ser mayor a 0' }, { status: 400 });
      }
      if (data.account === 'CHEQUES' && Math.abs(sumAlloc - Math.abs(txAmount)) > 1) {
        return NextResponse.json(
          {
            error: `La suma distribuida entre los clientes ($${sumAlloc.toLocaleString('es-AR')}) debe coincidir con el total del cheque ($${Math.abs(txAmount).toLocaleString('es-AR')})`
          },
          { status: 400 }
        );
      }

      let mainTreasuryTx: any = null;
      const createdAccountTxIds: string[] = [];

      for (let i = 0; i < data.clientAllocations.length; i++) {
        const alloc = data.clientAllocations[i];
        const allocAmount = Math.abs(parseFloat(alloc.amount) || 0);
        if (!alloc.clientId || allocAmount <= 0) continue;

        const allocTx = await prisma.treasuryTransaction.create({
          data: {
            date: parseToUtcNoon(data.date),
            amount: allocAmount,
            type: 'INCOME',
            account: data.account,
            category: 'Honorarios',
            description: data.description || 'Cobro compartido',
            clientId: alloc.clientId,
            parentTransactionId: mainTreasuryTx ? mainTreasuryTx.id : null,
          }
        });

        if (!mainTreasuryTx) {
          mainTreasuryTx = allocTx;
          if (data.account === 'CHEQUES' && Array.isArray(data.incomingChecks)) {
            for (const checkData of data.incomingChecks) {
              if (!checkData.number || !checkData.bank || !checkData.amount) continue;
              await prisma.check.create({
                data: {
                  number: checkData.number,
                  bank: checkData.bank,
                  issueDate: parseToUtcNoon(checkData.issueDate || data.date),
                  dueDate: parseToUtcNoon(checkData.dueDate),
                  amount: Math.abs(parseFloat(checkData.amount)),
                  clientId: alloc.clientId,
                  incomingTxId: mainTreasuryTx.id,
                  isEcheq: checkData.isEcheq === true
                }
              });
            }
          }
        }

        const accountTx = await prisma.accountTransaction.create({
          data: {
            clientId: alloc.clientId,
            date: parseToUtcNoon(data.date),
            type: 'PAYMENT',
            amount: allocAmount,
            description: `Pago ingresado en ${data.account} - ${data.description || ''}`,
          }
        });

        await prisma.treasuryTransaction.update({
          where: { id: allocTx.id },
          data: { accountTransactionId: accountTx.id }
        });
        createdAccountTxIds.push(accountTx.id);

        let allocParticipacion = 0;
        let allocPagoNeto = allocAmount;

        if (Array.isArray(alloc.selectedChargeIds) && alloc.selectedChargeIds.length > 0) {
          const charges = await prisma.accountTransaction.findMany({
            where: { id: { in: alloc.selectedChargeIds } },
            include: { paymentsApplied: true },
            orderBy: { date: 'asc' }
          });

          let remainingPayment = allocAmount;
          const createdApps = [];

          for (const charge of charges) {
            if (remainingPayment <= 0.001) break;
            const appliedToCharge = charge.paymentsApplied.reduce((s, app) => s + app.amount, 0);
            const chargeDebt = charge.amount - appliedToCharge;
            if (chargeDebt > 0.001) {
              const amountToApply = Math.min(remainingPayment, chargeDebt);
              await prisma.paymentApplication.create({
                data: {
                  chargeId: charge.id,
                  paymentId: accountTx.id,
                  amount: amountToApply
                }
              });
              createdApps.push({ amount: amountToApply, charge });
              remainingPayment -= amountToApply;
            }
          }

          await recalculatePaymentIva(accountTx.id);
          const updatedAccTx = await prisma.accountTransaction.findUnique({ where: { id: accountTx.id } });
          allocPagoNeto = updatedAccTx?.netAmount || allocAmount;

          for (const app of createdApps) {
            if (app.charge.collaboratorAmount && app.charge.collaboratorAmount > 0) {
              const proportion = app.amount / app.charge.amount;
              allocParticipacion += app.charge.collaboratorAmount * proportion;
            }
          }
        }

        if (data.account === 'BANCOS FEDE' || data.account === 'BANCOS JUANMA') {
          const retiroSocio = data.account === 'BANCOS FEDE' ? 'Retiro Fede' : 'Retiro Juanma';
          const retiroNetoAmount = Math.max(0, allocPagoNeto - allocParticipacion);
          const ivaAmount = allocAmount - allocPagoNeto;

          if (retiroNetoAmount > 0) {
            await prisma.treasuryTransaction.create({
              data: {
                date: parseToUtcNoon(data.date),
                amount: -retiroNetoAmount,
                type: 'EXPENSE',
                account: data.account,
                category: retiroSocio,
                description: `Retiro automático s/ cobro ${data.description || ''}`,
                clientId: alloc.clientId,
                parentTransactionId: mainTreasuryTx.id
              }
            });
          }

          if (ivaAmount > 0) {
            await prisma.treasuryTransaction.create({
              data: {
                date: parseToUtcNoon(data.date),
                amount: -ivaAmount,
                type: 'EXPENSE',
                account: data.account,
                category: retiroSocio,
                description: `Retiro automático IVA s/ cobro ${data.description || ''}`,
                clientId: alloc.clientId,
                parentTransactionId: mainTreasuryTx.id
              }
            });
          }
        }
      }

      return NextResponse.json({ ...mainTreasuryTx, createdAccountTxIds }, { status: 201 });
    }

    const allowsEmployee = data.category === 'Sueldos' || data.category?.includes('Participacion') || data.category?.includes('Participación');

    const nuevaTransaccion = await prisma.treasuryTransaction.create({
      data: {
        date: parseToUtcNoon(data.date),
        amount: txAmount,
        type: data.type, // INCOME | EXPENSE
        account: data.account, // CAJA | BANCOS | CHEQUES
        category: data.category, // Honorarios, Gastos, Retiro Fede, etc
        description: data.description || null,
        clientId: data.clientId || null,
        employeeId: allowsEmployee ? (data.employeeId || null) : null,
      }
    });

    // Handle INCOMING Checks
    if (data.account === 'CHEQUES' && data.type === 'INCOME') {
      for (const checkData of data.incomingChecks) {
        if (!checkData.number || !checkData.bank || !checkData.amount) continue;
        
        await prisma.check.create({
          data: {
            number: checkData.number,
            bank: checkData.bank,
            issueDate: parseToUtcNoon(checkData.issueDate || data.date),
            dueDate: parseToUtcNoon(checkData.dueDate),
            amount: Math.abs(parseFloat(checkData.amount)),
            clientId: data.clientId || null,
            incomingTxId: nuevaTransaccion.id,
            isEcheq: checkData.isEcheq === true
          }
        });
      }
    }

    // Handle OUTGOING Checks
    if (data.account === 'CHEQUES' && data.type !== 'INCOME') {
      await prisma.check.updateMany({
        where: { id: { in: data.selectedCheckIds } },
        data: { status: 'DELIVERED', outgoingTxId: nuevaTransaccion.id }
      });
    }

    let participacionPagaEnTesoreria = 0;
    let pagoNetoTesoreria = Math.abs(txAmount);
    let createdAccountTxId: string | null = null;
    // Si es un ingreso por "Honorarios" y tiene un clientId asociado, registrar el pago en cuenta corriente
    if (data.type === 'INCOME' && data.category === 'Honorarios' && data.clientId) {
      const accountTx = await prisma.accountTransaction.create({
        data: {
          clientId: data.clientId,
          date: parseToUtcNoon(data.date),
          type: 'PAYMENT',
          amount: Math.abs(txAmount),
          description: `Pago ingresado en ${data.account} - ${data.description || ''}`,
        }
      });
      createdAccountTxId = accountTx.id;
      
      await prisma.treasuryTransaction.update({
        where: { id: nuevaTransaccion.id },
        data: { accountTransactionId: accountTx.id }
      });

      // Si nos pasaron cargos seleccionados desde Tesorería, aplicar el pago a esos cargos
      if (data.selectedChargeIds && Array.isArray(data.selectedChargeIds) && data.selectedChargeIds.length > 0) {
        const charges = await prisma.accountTransaction.findMany({
          where: { id: { in: data.selectedChargeIds } },
          include: { paymentsApplied: true },
          orderBy: { date: 'asc' }
        });

        let remainingPayment = Math.abs(txAmount);

        const createdApplications = [];
        for (const charge of charges) {
          if (remainingPayment <= 0.001) break;

          const appliedToCharge = charge.paymentsApplied.reduce((sum, app) => sum + app.amount, 0);
          const chargeDebt = charge.amount - appliedToCharge;

          if (chargeDebt > 0.001) {
            const amountToApply = Math.min(remainingPayment, chargeDebt);
            await prisma.paymentApplication.create({
              data: {
                chargeId: charge.id,
                paymentId: accountTx.id,
                amount: amountToApply
              }
            });
            createdApplications.push({ amount: amountToApply, charge });
            remainingPayment -= amountToApply;
          }
        }
        
        await recalculatePaymentIva(accountTx.id);

        const updatedAccountTx = await prisma.accountTransaction.findUnique({
          where: { id: accountTx.id }
        });
        pagoNetoTesoreria = updatedAccountTx?.netAmount || Math.abs(txAmount);

        // Calculate participacion paid to net the withdrawal
        for (const app of createdApplications) {
          if (app.charge.collaboratorAmount && app.charge.collaboratorAmount > 0) {
            const proportion = app.amount / app.charge.amount;
            participacionPagaEnTesoreria += app.charge.collaboratorAmount * proportion;
          }
        }
      }
    }

    // 5. Automatización: Retiros y Reintegros automáticos en Bancos
    if (data.account === 'BANCOS FEDE' || data.account === 'BANCOS JUANMA') {
      const retiroSocio = data.account === 'BANCOS FEDE' ? 'Retiro Fede' : 'Retiro Juanma';

      if (data.type === 'INCOME' && data.category !== 'Retiro Fede' && data.category !== 'Retiro Juanma') {
        const retiroNetoAmount = Math.max(0, pagoNetoTesoreria - participacionPagaEnTesoreria);
        const ivaAmount = Math.abs(txAmount) - pagoNetoTesoreria;

        if (retiroNetoAmount > 0) {
          await prisma.treasuryTransaction.create({
            data: {
              date: parseToUtcNoon(data.date),
              amount: -retiroNetoAmount,
              type: 'EXPENSE',
              account: data.account,
              category: retiroSocio,
              description: `Retiro automático s/ cobro ${data.description || ''}`,
              clientId: data.clientId || null,
              parentTransactionId: nuevaTransaccion.id
            }
          });
        }

        if (ivaAmount > 0) {
          await prisma.treasuryTransaction.create({
            data: {
              date: parseToUtcNoon(data.date),
              amount: -ivaAmount,
              type: 'EXPENSE',
              account: data.account,
              category: retiroSocio,
              description: `Retiro automático IVA s/ cobro ${data.description || ''}`,
              clientId: data.clientId || null,
              parentTransactionId: nuevaTransaccion.id
            }
          });
        }
      } else if (data.type === 'EXPENSE') {
        // Si el banco pagó un gasto que no es un retiro (ej. Alquiler), registrar un Reintegro de Retiro para llevar la caja a 0
        if (data.category !== 'Retiro Fede' && data.category !== 'Retiro Juanma' && data.category !== 'Participacion') {
          await prisma.treasuryTransaction.create({
            data: {
              date: parseToUtcNoon(data.date),
              amount: Math.abs(txAmount),
              type: 'INCOME',
              account: data.account,
              category: retiroSocio,
              description: `Reintegro automático por pago de gasto ${data.description || ''}`,
              clientId: data.clientId || null,
              parentTransactionId: nuevaTransaccion.id
            }
          });
        }
      }
    }

    // 6. Automatización: Si es un pago de Sueldos con Empleado, impactar en la planilla (Salary)
    if (data.type === 'EXPENSE' && data.category === 'Sueldos' && data.employeeId && data.salaryMonth) {
      // Usar exactamente el mes que eligió el usuario en la interfaz
      const existingSalary = await prisma.salary.findUnique({
        where: {
          employeeId_month: {
            employeeId: data.employeeId,
            month: data.salaryMonth
          }
        }
      });

      if (existingSalary) {
        await prisma.salary.update({
          where: { id: existingSalary.id },
          data: {
            // Si ya estaba liquidado y pagado (amount > 0 y isPaid), sumamos el pago adicional al monto para que no quede oculto
            ...(existingSalary.isPaid && existingSalary.amount > 0
              ? { amount: { increment: Math.abs(txAmount) } }
              : {}),
            treasuryTxs: {
              connect: { id: nuevaTransaccion.id }
            }
          }
        });
      } else {
        await prisma.salary.create({
          data: {
            employeeId: data.employeeId,
            month: data.salaryMonth,
            amount: 0,
            isPaid: false,
            treasuryTxs: {
              connect: { id: nuevaTransaccion.id }
            }
          }
        });
      }
    }

    return NextResponse.json(
      {
        ...nuevaTransaccion,
        accountTransactionId: createdAccountTxId,
        createdAccountTxIds: createdAccountTxId ? [createdAccountTxId] : []
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: 'Error al registrar movimiento' }, { status: 500 });
  }
}
