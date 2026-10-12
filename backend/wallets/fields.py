from django.db import models


class SQLServerUUIDField(models.UUIDField):
    """Preserve hyphens for existing SQL Server uniqueidentifier columns.

    mssql-django normally stores UUIDField as char(32); our SQL schema uses
    native uniqueidentifier, which requires the canonical UUID string.
    """
    def db_type(self, connection):
        if connection.vendor == "microsoft":
            return "uniqueidentifier"
        return super().db_type(connection)

    def get_db_prep_value(self, value, connection, prepared=False):
        if value is None:
            return None
        if connection.vendor == "microsoft":
            return str(self.to_python(value))
        return super().get_db_prep_value(value, connection, prepared)
