import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'users', schema: 'identity' })
@Index('uq_identity_users_app_email', ['applicationId', 'email'], { unique: true })
@Index('uq_identity_users_app_login_phone', ['applicationId', 'loginPhoneNumber'], {
  unique: true,
  where: 'login_phone_number IS NOT NULL',
})
@Index('uq_identity_users_app_username', ['applicationId', 'username'], {
  unique: true,
  where: 'username IS NOT NULL',
})
export class User {
  @PrimaryColumn({ type: 'text' }) id!: string;
  @Column({ name: 'application_id', type: 'uuid' }) applicationId!: string;
  @Column({ type: 'text' }) name!: string;
  @Column({ type: 'citext', nullable: true }) email?: string | null;
  @Column({ name: 'login_method', type: 'text', default: 'email' })
  loginMethod!: 'email' | 'phone';
  @Column({ name: 'login_phone_number', type: 'text', nullable: true })
  loginPhoneNumber?: string | null;
  @Column({ name: 'login_phone_verified_at', type: 'timestamptz', nullable: true })
  loginPhoneVerifiedAt?: Date | null;
  @Column({ name: 'email_verified', type: 'boolean', default: false })
  emailVerified!: boolean;
  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt?: Date;
  @Column({ type: 'text', nullable: true }) image?: string;
  @Column({ type: 'citext', nullable: true }) username?: string;
  @Column({ name: 'credential_version', type: 'bigint', default: 0 })
  credentialVersion!: string;
  @Column({ name: 'deletion_reason', type: 'text', nullable: true })
  deletionReason?: 'user_requested' | 'registration_cleanup';
  @Column({ name: 'phone_number', type: 'text', nullable: true }) phoneNumber?: string;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt?: Date;
  @Column({ name: 'first_login_at', type: 'timestamptz', nullable: true })
  firstLoginAt?: Date;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
