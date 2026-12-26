from django.http import JsonResponse
from django.views.decorators.http import require_GET, require_POST, require_http_methods
from .views import endpoint, body
from . import credit_services as services


@require_http_methods(["GET", "POST"])
@endpoint()
def requests(request):
    if request.method == "GET":
        return JsonResponse(services.request_list(request.user, request.GET))
    item, created = services.submit_request(request.user, body(request))
    return JsonResponse({"request": item}, status=201 if created else 200)


@require_GET
@endpoint()
def admin_requests(request):
    return JsonResponse(services.admin_requests(request.user, request.GET))


@require_GET
@endpoint()
def admin_wallets(request):
    return JsonResponse(services.admin_wallets(request.user, request.GET))


@require_POST
@endpoint()
def review(request, request_id):
    return JsonResponse({"request": services.review_request(request.user, request_id, body(request))})


@require_POST
@endpoint()
def edit(request, wallet_id):
    return JsonResponse(services.edit_wallet(request.user, wallet_id, body(request)))


@require_GET
@endpoint()
def audit(request, wallet_id):
    return JsonResponse(services.audit_history(request.user, wallet_id, request.GET))


@require_POST
@endpoint()
def update_request(request, request_id):
    return JsonResponse({"request": services.update_request(request.user, request_id, body(request))})
