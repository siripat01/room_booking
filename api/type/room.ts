export type CreateRoomInput = {
    organizationId: string;
    name: string;
    description?: string;
    capacity: number;
    floor: string;
    amenities: string[];
    allowedRoles?: string[];
    autoApprove?: boolean;
}