from rest_framework.permissions import BasePermission
from .models import ADMIN_ROLES, Role


class IsAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_active
            and request.user.role in ADMIN_ROLES
            and request.user.is_staff
        )


class IsSuperAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user
            and request.user.is_authenticated
            and request.user.is_active
            and request.user.role == Role.SUPERADMIN
            and request.user.is_staff
        )
