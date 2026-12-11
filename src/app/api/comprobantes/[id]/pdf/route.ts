import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const tx = await prisma.accountTransaction.findUnique({
      where: { id },
      select: {
        receiptNumber: true,
        receiptFileBase64: true
      }
    });

    if (!tx || !tx.receiptFileBase64) {
      return NextResponse.json({ error: 'PDF no encontrado' }, { status: 404 });
    }

    return NextResponse.json({
      receiptNumber: tx.receiptNumber,
      receiptFileBase64: tx.receiptFileBase64
    });
  } catch (error) {
    console.error('Error fetching comprobante PDF:', error);
    return NextResponse.json({ error: 'Error al obtener el PDF' }, { status: 500 });
  }
}
