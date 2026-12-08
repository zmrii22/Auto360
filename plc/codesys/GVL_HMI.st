(* =====================================================================
   AutoLine 360 - OLF-4 - HMI / SCADA interface
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.applyCommand() in packages/controller/src/controller.ts

   Command tags are one-scan pulses: the HMI sets them, PRG_Main consumes
   and clears them in the same scan and writes iCmdResult.
   User login, roles, the audit trail and e-signatures belong to the
   SCADA/MES layer (packages/simulation/src/gmp.ts), not to the PLC. The
   PLC only receives xSessionActive and the approved batch.
   ===================================================================== *)
{attribute 'qualified_only'}
VAR_GLOBAL
    (* ---------------- commands (pulses) ---------------- *)
    xCmdStart          : BOOL;
    xCmdStop           : BOOL;
    xCmdHold           : BOOL;
    xCmdUnhold         : BOOL;
    xCmdReset          : BOOL;
    xCmdClear          : BOOL;
    xCmdAckAll         : BOOL;
    eCmdAckOne         : E_AlarmCode;     (* NONE = no single acknowledge *)
    xCmdConfirmClearance : BOOL;
    xCmdSetMode        : BOOL;
    eModeReq           : E_MachineMode := E_MachineMode.PRODUCTION;
    eJogReq            : E_JogKind;       (* pulse: NONE when idle *)
    usiJogHead         : USINT;           (* TEST_REJECT head 1..4 *)

    (* setpoint change request: validated, applied or refused with ALM-020 *)
    xCmdApplySetpoints : BOOL;
    uiCycleRateReq     : UINT;
    rFillTrimReq       : REAL;
    xWeightControlReq  : BOOL;
    udiBatchTargetReq  : UDINT;

    (* batch: written by the SCADA/MES layer after CREATE_BATCH *)
    xCmdLoadBatch      : BOOL;
    sBatchNoReq        : STRING(24);
    stRecipeReq        : ST_Recipe;
    udiTargetReq       : UDINT;           (* 0 = unlimited *)
    xCmdUnloadBatch    : BOOL;

    (* status from the SCADA layer *)
    xSessionActive     : BOOL;            (* an operator is logged in at the HMI *)

    (* ---------------- result of the last command ---------------- *)
    iCmdResult         : INT;             (* 1 accepted, -1 refused, 0 none *)
    sCmdReason         : STRING(80);

    (* ---------------- status ---------------- *)
    eState             : E_PackMLState := E_PackMLState.STOPPED;
    eMode              : E_MachineMode := E_MachineMode.PRODUCTION;
    eStep              : E_CycleStep;
    xBatchLoaded       : BOOL;
    sBatchNo           : STRING(24);
    stRecipe           : ST_Recipe;
    udiBatchTarget     : UDINT;
    stCounters         : ST_Counters;
    uiInMachine        : UINT;
    uiPendingGood      : UINT;
    xLineClearancePending : BOOL;
    astNozzle          : ARRAY[1..4] OF ST_Nozzle;
    udiLastCycleMs     : UDINT;
    eFirstAbort        : E_AlarmCode;
    xStartReady        : BOOL;            (* every start permissive true *)
END_VAR
