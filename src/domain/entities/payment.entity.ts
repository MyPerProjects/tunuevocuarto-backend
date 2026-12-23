import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
  Unique,
} from 'typeorm';
import { Lease } from './lease.entity';

export type PaymentStatus = 'pendiente' | 'pagado';

@Entity('payments')
@Unique('UQ_payment_lease_period', ['lease', 'periodYear', 'periodMonth'])
export class Payment {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'int' })
  periodYear!: number;

  @Column({ type: 'int' })
  periodMonth!: number; // 1 a 12

  @Column({ type: 'decimal', precision: 10, scale: 2 })
  amount!: number;

  @Column({ type: 'date' })
  dueDate!: string; // YYYY-MM-DD

  @Column({ default: 'pendiente' })
  status!: PaymentStatus;

  @Column({ type: 'timestamp', nullable: true })
  paidAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @ManyToOne(() => Lease, (lease) => lease.payments, { onDelete: 'CASCADE' })
  lease!: Lease;
}
